// Arc Assistant: a floating robot with its own chats. It thinks through the
// user's Agents provider in hidden, unsaved provider chats and acts on Arc
// through permissioned MCP tools.

const SERVER_NAME = "arc";
const SELF_ID = "arc-assistant";
const VIEW_NAMES = ["explorer", "search", "settings", "themeMaker", "preview", "agents", "github", "issues", "plugins", "builder", "remote", "terminal", "assistant"];
const OPEN_ONLY_VIEWS = new Set(["terminal", "assistant"]);
const WINDOW_ACTIONS = ["minimize", "maximize", "fullscreen", "exit_fullscreen", "center"];
const ROBOT_SIZE = { width: 52, height: 52 };
const ROBOT_SCALE = { min: 0.6, max: 2, step: 0.1 };
const CHAT_SIZE = { width: 360, height: 420 };
const BUBBLE_WIDTH = 340;
const BUBBLE_MIN_MS = 6_000;
const BUBBLE_MAX_MS = 25_000;
const DEFAULT_SHORTCUTS = { ask: "ctrl+alt+a", talk: "ctrl+alt+s" };
const DEFAULT_ROBOT_COLOR = "#7c9cff";
const ROBOT_SHAPES = [
  { value: "square", label: "Rounded square" },
  { value: "round", label: "Round" },
  { value: "blob", label: "Blob" },
  { value: "capsule", label: "Capsule" },
];
const EDGE_SNAP = 24;
const RELEASE_GRACE_MS = 220;
const BLUR_GRACE_MS = 400;
const SLEEP_AFTER_MS = 120_000;
const MAX_CHATS = 40;
const MAX_MESSAGES = 200;
const MAX_MESSAGE_CHARS = 20_000;
const RECAP_CHARS = 8_000;
const CAPABILITIES = ["edit", "terminal", "arc", "agents"];
const CAPABILITY_LABELS = {
  read: "Read files and move around Arc",
  edit: "Change files",
  terminal: "Run terminal commands",
  arc: "Change Arc",
  agents: "Start and message Agents chats",
  speech: "Use the microphone",
};
const CAPABILITY_HINTS = {
  edit: "Create, rename, and delete files. Code edits always show a diff first.",
  terminal: "Open a terminal and run a command.",
  arc: "Themes, settings, panels, previews, and notifications.",
  agents: "Start chats in the Agents tab or send them messages.",
};
const BLOCKED_SETTING_KEYS = /remote|push|agent|token|secret|password|plugin|update|trust|speech/i;

export const INSTRUCTIONS = [
  "You are Arc Assistant, a small robot that lives inside the Arc code editor.",
  `Arc actions are MCP tools from the "${SERVER_NAME}" server (names start with arc_). Use them for anything in Arc instead of guessing at UI state.`,
  "Pick the most direct tool. arc_app_state shows open files, views, terminals, and themes in one call. arc_panel opens, closes, or toggles views. arc_list_commands and arc_run_command reach every command palette action. arc_get_settings lists settings with labels and current values before arc_update_settings changes them.",
  "Other tool families: files and tabs (arc_open_file, arc_close_file, arc_save_file, arc_format_file, arc_split_editor), plugins (arc_list_plugins, arc_set_plugin_enabled), Agents (arc_agents_new_chat, arc_agents_add_project, arc_agents_open_project, arc_list_agent_projects), terminals (arc_run_terminal, arc_list_terminals, arc_terminal_send, arc_terminal_close), workspaces (arc_open_workspace), and the window (arc_window).",
  "Messages may end with an [Editor context] block that names the active file, cursor, and selection. Call arc_context when you need more.",
  "Read before you write. Propose code changes with arc_apply_edit so the user sees a diff and can apply or cancel it.",
  "When the target file, selection, or intent is ambiguous, ask one short question (arc_ask_user, or a plain reply) instead of guessing.",
  "Never claim an action succeeded unless the tool result says it did. A denied tool means the user said no: do not retry it.",
  "Keep answers short and friendly. Use fenced code blocks for code.",
].join("\n");

// ---------- Pure helpers (exported for tests) ----------

/** Normalizes a workspace-relative path and rejects absolute paths and traversal. */
export function resolveWorkspacePath(input) {
  if (typeof input !== "string") throw new Error("A workspace-relative path is required.");
  const raw = input.trim().replaceAll("\\", "/");
  if (!raw || raw === ".") return "";
  if (raw.startsWith("/") || /^[a-z]:/i.test(raw) || raw.startsWith("~") || /^[a-z][a-z0-9+.-]*:\/\//i.test(raw)) {
    throw new Error("Use a path relative to the workspace.");
  }
  const parts = [];
  for (const part of raw.split("/")) {
    if (!part || part === ".") continue;
    if (part === "..") throw new Error("Paths may not leave the workspace.");
    parts.push(part);
  }
  return parts.join("/");
}

/** Turns an editor path into a workspace-relative path, or null when outside the workspace. */
export function toWorkspaceRelative(path, workspace) {
  if (!path) return null;
  const normalized = path.replaceAll("\\", "/");
  const root = (workspace || "").replaceAll("\\", "/").replace(/\/$/, "");
  if (root && (normalized === root || normalized.startsWith(`${root}/`))) return normalized.slice(root.length + 1);
  if (normalized.startsWith("/") || /^[a-z]:/i.test(normalized)) return null;
  return normalized;
}

/** allow, ask, or deny for one capability given the plugin configuration. */
export function permissionDecision(capability, config) {
  if (capability === "read") return "allow";
  if (capability === "speech") return config.allowSpeech ? "allow" : "deny";
  if (config.autoMode) return "allow";
  const value = config[`permission.${capability}`];
  return value === "always" ? "allow" : "ask";
}

export function clampPosition(position, viewport, size = ROBOT_SIZE) {
  const maxX = Math.max(0, viewport.width - size.width);
  const maxY = Math.max(0, viewport.height - size.height);
  let x = Math.min(Math.max(0, position.x), maxX);
  let y = Math.min(Math.max(0, position.y), maxY);
  if (x < EDGE_SNAP) x = 0;
  else if (maxX - x < EDGE_SNAP) x = maxX;
  if (y < EDGE_SNAP) y = 0;
  else if (maxY - y < EDGE_SNAP) y = maxY;
  return { x, y };
}

export function defaultPosition(viewport, size = ROBOT_SIZE) {
  return clampPosition({ x: viewport.width - size.width - 32, y: viewport.height - size.height - 56 }, viewport, size);
}

/** Places a box with its top-left near `point`, kept inside the window with a margin. */
export function placeBox(point, size, viewport, margin = 12) {
  const x = Math.min(Math.max(margin, point.x), Math.max(margin, viewport.width - size.width - margin));
  const y = Math.min(Math.max(margin, point.y), Math.max(margin, viewport.height - size.height - margin));
  return { x, y };
}

/** Places a box beside the robot: above it when there is room, otherwise below, right-aligned to it. */
export function placeBesideRobot(robot, size, viewport, gap = 10, robotSize = ROBOT_SIZE) {
  const above = robot.y - size.height - gap;
  const y = above >= 12 ? above : robot.y + robotSize.height + gap;
  return placeBox({ x: robot.x + robotSize.width - size.width, y }, size, viewport);
}

/** Tail position inside the bubble so it points at the robot's center, kept off the rounded corners. */
export function bubbleTailX(robotCenter, bubbleWidth, inset = 24) {
  return Math.min(Math.max(inset, robotCenter), Math.max(inset, bubbleWidth - inset));
}

/**
 * Whether a keyup really ends a held shortcut. A modifier keyup counts only when none of the
 * shortcut's modifiers are still down, because the editor can report a stray modifier keyup
 * (AltGr, key repeat) while the user still holds the keys. The main key ends it directly.
 */
export function endsHeldShortcut(event, shortcut) {
  const parts = String(shortcut).toLowerCase().split("+").map((part) => part.trim());
  const key = parts.find((part) => !["ctrl", "cmd", "meta", "alt", "option", "shift"].includes(part));
  const pressed = event.key === " " ? "space" : String(event.key).toLowerCase();
  if (key && pressed === key) return true;
  if (!["control", "alt", "altgraph", "shift", "meta"].includes(pressed)) return false;
  const stillDown = (parts.some((part) => ["ctrl", "cmd", "meta"].includes(part)) && (event.ctrlKey || event.metaKey))
    || (parts.some((part) => ["alt", "option"].includes(part)) && event.altKey)
    || (parts.includes("shift") && event.shiftKey);
  return !stillDown;
}

/** Robot box size for a scale factor from the size slider. */
export function robotBoxSize(scale) {
  const factor = Math.min(ROBOT_SCALE.max, Math.max(ROBOT_SCALE.min, Number(scale) || 1));
  return { width: Math.round(ROBOT_SIZE.width * factor), height: Math.round(ROBOT_SIZE.height * factor) };
}

/** Robot body and eye colors from the selected editor color theme, or a custom color with contrasting eyes. */
export function robotPalette(mode, color, theme = {}) {
  if (mode === "accent" && theme.accent) return { body: theme.accent, eye: theme.accentText || contrastInk(theme.accent) };
  if (mode === "custom" && /^#[0-9a-f]{6}/i.test(color || "")) return { body: color.slice(0, 7), eye: contrastInk(color) };
  if (theme.text) return { body: theme.text, eye: theme.editor || theme.background || contrastInk(theme.text) };
  return { body: "var(--app-text)", eye: "var(--app-canvas)" };
}

export function contrastInk(color) {
  if (!/^#[0-9a-f]{6}/i.test(color || "")) return "var(--app-canvas)";
  const [r, g, b] = [1, 3, 5].map((index) => Number.parseInt(color.slice(index, index + 2), 16) / 255)
    .map((channel) => (channel <= 0.03928 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b > 0.4 ? "#101114" : "#f6f7f9";
}

/** Where the robot sits while following the mouse: just below and right of the pointer. */
export function followPoint(pointer) {
  return { x: pointer.x + 22, y: pointer.y + 22 };
}

export function lineOfOffset(text, offset) {
  let line = 1;
  for (let index = 0; index < offset && index < text.length; index += 1) if (text[index] === "\n") line += 1;
  return line;
}

/** Offsets of whole lines `startLine..endLine` (1-based, inclusive). */
export function lineRange(text, startLine, endLine) {
  const lines = text.split("\n");
  const first = Math.max(1, Math.min(startLine, lines.length));
  const last = Math.max(first, Math.min(endLine, lines.length));
  let from = 0;
  for (let index = 0; index < first - 1; index += 1) from += lines[index].length + 1;
  let to = from;
  for (let index = first - 1; index < last; index += 1) to += lines[index].length + (index < lines.length - 1 ? 1 : 0);
  return { from, to: last < lines.length ? to - 1 : to };
}

/** The context block attached to a prompt: file, language, cursor, and selection. */
export function buildContextBlock(context) {
  if (!context) return "";
  const lines = [`[Editor context] file: ${context.path} (${context.language || "plain text"}), cursor line ${context.cursorLine}`];
  if (context.selectionText) {
    lines.push(`Selected lines ${context.startLine}-${context.endLine}:`, "```" + (context.language || ""), context.selectionText, "```");
  }
  return lines.join("\n");
}

/** Short placeholder that tells the user what the assistant can already see. */
export function contextPlaceholder(context) {
  if (!context) return "Ask Arc Assistant…";
  const name = context.path.split("/").pop();
  if (context.selectionText) {
    return context.startLine === context.endLine
      ? `Ask about line ${context.startLine} of ${name}…`
      : `Ask about lines ${context.startLine}–${context.endLine} of ${name}…`;
  }
  return `Ask about ${name}…`;
}

/** Earlier messages of a saved chat, for a provider chat that starts without them. */
export function chatRecap(messages, limit = RECAP_CHARS) {
  const lines = [];
  let used = 0;
  for (const message of [...messages].reverse()) {
    if (message.role !== "user" && message.role !== "assistant") continue;
    const line = `${message.role === "user" ? "User" : "Assistant"}: ${message.text}`;
    if (used + line.length > limit) break;
    lines.unshift(line);
    used += line.length;
  }
  return lines.length ? `[Earlier in this conversation]\n${lines.join("\n\n")}\n[End of earlier messages]` : "";
}

export function chatTitle(text) {
  const line = text.trim().split("\n")[0] ?? "";
  return line.length > 60 ? `${line.slice(0, 57)}…` : line || "New chat";
}

/** Splits assistant text into prose and fenced code blocks. */
export function parseMarkdownBlocks(text) {
  const blocks = [];
  const pattern = /```([\w+-]*)\n?([\s\S]*?)(```|$)/g;
  let last = 0;
  for (const match of text.matchAll(pattern)) {
    if (match.index > last) blocks.push({ type: "text", text: text.slice(last, match.index) });
    blocks.push({ type: "code", lang: match[1] || "", text: match[2].replace(/\n$/, "") });
    last = match.index + match[0].length;
  }
  if (last < text.length) blocks.push({ type: "text", text: text.slice(last) });
  return blocks.filter((block) => block.type === "code" || block.text.trim());
}

/** Line diff (LCS) as rows of { kind: "same" | "add" | "remove", text }. */
export function diffLines(before, after) {
  const a = before.split("\n");
  const b = after.split("\n");
  if (a.length * b.length > 250_000) {
    return [...a.map((text) => ({ kind: "remove", text })), ...b.map((text) => ({ kind: "add", text }))];
  }
  const table = Array.from({ length: a.length + 1 }, () => new Uint32Array(b.length + 1));
  for (let i = a.length - 1; i >= 0; i -= 1) {
    for (let j = b.length - 1; j >= 0; j -= 1) {
      table[i][j] = a[i] === b[j] ? table[i + 1][j + 1] + 1 : Math.max(table[i + 1][j], table[i][j + 1]);
    }
  }
  const rows = [];
  let i = 0;
  let j = 0;
  while (i < a.length && j < b.length) {
    if (a[i] === b[j]) { rows.push({ kind: "same", text: a[i] }); i += 1; j += 1; }
    else if (table[i + 1][j] >= table[i][j + 1]) { rows.push({ kind: "remove", text: a[i] }); i += 1; }
    else { rows.push({ kind: "add", text: b[j] }); j += 1; }
  }
  while (i < a.length) rows.push({ kind: "remove", text: a[i++] });
  while (j < b.length) rows.push({ kind: "add", text: b[j++] });
  return rows;
}

export function safeSettingsPatch(patch) {
  if (!patch || typeof patch !== "object" || Array.isArray(patch)) throw new Error("Settings must be an object.");
  const blocked = Object.keys(patch).filter((key) => BLOCKED_SETTING_KEYS.test(key));
  if (blocked.length) throw new Error(`These settings cannot be changed by the assistant: ${blocked.join(", ")}.`);
  return patch;
}

/** Validates an arc_panel request and returns the normalized action. */
export function panelRequest(panel, action = "open") {
  if (!VIEW_NAMES.includes(panel)) throw new Error(`Unknown panel: ${panel}. Use one of ${VIEW_NAMES.join(", ")}.`);
  if (!["open", "close", "toggle"].includes(action)) throw new Error(`Unknown action: ${action}.`);
  if (OPEN_ONLY_VIEWS.has(panel) && action !== "open") throw new Error(`${panel} can only be opened here.${panel === "terminal" ? " Use arc_terminal_close to close a terminal." : ""}`);
  return { panel, action };
}

/** Settings the assistant may see: blocked keys are dropped and an optional query filters by id, label, or section. */
export function visibleSettings(descriptions, query) {
  const needle = typeof query === "string" ? query.trim().toLowerCase() : "";
  return descriptions
    .filter((entry) => !BLOCKED_SETTING_KEYS.test(entry.id))
    .filter((entry) => !needle || `${entry.id} ${entry.label} ${entry.section} ${entry.description ?? ""}`.toLowerCase().includes(needle));
}

function toolError(text) {
  return { content: [{ type: "text", text }], isError: true };
}

function toolText(value) {
  return { content: [{ type: "text", text: typeof value === "string" ? value : JSON.stringify(value, null, 2) }] };
}

function objectSchema(properties, required = []) {
  return { type: "object", properties, required, additionalProperties: false };
}

function viewport() {
  return { width: window.innerWidth, height: window.innerHeight };
}

function sizeOf(node, fallback) {
  return { width: Math.min(node.offsetWidth || fallback.width, window.innerWidth - 24), height: node.offsetHeight || fallback.height };
}

function delay(api, ms) {
  return new Promise((resolve) => { api.timers.setTimeout(resolve, ms); });
}

function shellQuote(value) {
  return `'${String(value).replaceAll("'", "'\\''")}'`;
}

function newId(prefix) {
  try { return `${prefix}-${crypto.randomUUID()}`; } catch { return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`; }
}

function formatWhen(iso) {
  try {
    return new Date(iso).toLocaleString(undefined, { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" });
  } catch {
    return "";
  }
}

// ---------- Styles ----------

const CSS = `
.arc-assistant-root { position: fixed; inset: 0; pointer-events: none; z-index: calc(var(--z-plugin-overlay, 120) - 1); font-family: var(--font-ui); }
.arc-assistant-root.is-hidden .arc-assistant-robot { display: none; }

.arc-assistant-robot {
  --u: calc(var(--arc-robot-scale, 1) * 1px);
  --arc-robot-radius: 34%; --arc-robot-w: calc(40 * var(--u)); --arc-robot-h: calc(40 * var(--u));
  position: absolute; width: ${ROBOT_SIZE.width}px; height: ${ROBOT_SIZE.height}px; padding: 0; border: none; background: none;
  pointer-events: auto; cursor: grab; touch-action: none; outline: none; display: grid; place-items: center;
}
.arc-assistant-robot[data-shape="round"] { --arc-robot-radius: 50%; }
.arc-assistant-robot[data-shape="blob"] { --arc-robot-radius: 58% 42% 54% 46% / 46% 56% 44% 54%; --arc-robot-w: calc(42 * var(--u)); }
.arc-assistant-robot[data-shape="capsule"] { --arc-robot-radius: calc(999 * var(--u)); --arc-robot-w: calc(50 * var(--u)); --arc-robot-h: calc(34 * var(--u)); }
.arc-assistant-robot:active { cursor: grabbing; }
.arc-assistant-shell {
  position: relative; width: var(--arc-robot-w); height: var(--arc-robot-h); display: grid; place-items: center;
  background: var(--arc-robot-body, var(--app-text)); border-radius: var(--arc-robot-radius);
  box-shadow: var(--app-shadow-md);
  transition: border-radius 420ms var(--ease-standard), transform 420ms var(--ease-standard), width 420ms var(--ease-standard), height 420ms var(--ease-standard), background var(--motion-base) var(--ease-standard);
  animation: arc-assistant-breathe 4.2s ease-in-out infinite;
}
.arc-assistant-robot:focus-visible .arc-assistant-shell { box-shadow: 0 0 0 calc(2 * var(--u)) var(--app-canvas), 0 0 0 calc(4 * var(--u)) var(--app-focus-ring), var(--app-shadow-md); }
.arc-assistant-ring {
  position: absolute; inset: -calc(6 * var(--u)); border-radius: inherit; border: calc(2 * var(--u)) solid var(--app-accent); opacity: 0;
  transition: opacity var(--motion-base) var(--ease-standard);
}
.arc-assistant-eyes { display: flex; gap: calc(7 * var(--u)); transition: transform var(--motion-fast) var(--ease-standard), gap 420ms var(--ease-standard); }
.arc-assistant-eye {
  width: calc(8 * var(--u)); height: calc(10 * var(--u)); border-radius: calc(3 * var(--u)); background: var(--arc-robot-eye, var(--app-canvas));
  transition: transform 160ms var(--ease-standard), width 420ms var(--ease-standard), height 420ms var(--ease-standard), border-radius 420ms var(--ease-standard), background var(--motion-base) var(--ease-standard);
}
.arc-assistant-robot.is-blinking .arc-assistant-eye { transform: scaleY(0.1); }
.arc-assistant-robot.is-following .arc-assistant-shell { animation: none; transform: rotate(-4deg); }
.arc-assistant-robot.is-dragging { cursor: grabbing; }
.arc-assistant-robot.is-dragging .arc-assistant-shell { animation: none; transform: rotate(var(--arc-robot-tilt, 0deg)) scale(1.06); transition: transform 120ms ease-out; }

.arc-assistant-robot[data-mood="listen"] .arc-assistant-shell { width: calc(var(--arc-robot-w) + calc(6 * var(--u))); height: calc(var(--arc-robot-w) + calc(6 * var(--u))); border-radius: 50%; animation: none; transform: rotate(-6deg); }
.arc-assistant-robot[data-mood="listen"] .arc-assistant-ring { opacity: 1; animation: arc-assistant-listen 1.3s ease-out infinite; }
.arc-assistant-robot[data-mood="listen"] .arc-assistant-eyes { gap: calc(9 * var(--u)); }
.arc-assistant-robot[data-mood="listen"] .arc-assistant-eye { width: calc(10 * var(--u)); height: calc(12 * var(--u)); border-radius: 50%; }
.arc-assistant-robot[data-mood="think"] .arc-assistant-shell { border-radius: 26%; transform: rotate(45deg) scale(0.9); animation: none; }
.arc-assistant-robot[data-mood="think"] .arc-assistant-eyes { transform: rotate(-45deg); animation: arc-assistant-scan 1.4s ease-in-out infinite; }
.arc-assistant-robot[data-mood="think"] .arc-assistant-eye { height: calc(4 * var(--u)); border-radius: calc(2 * var(--u)); }
.arc-assistant-robot[data-mood="speak"] .arc-assistant-shell { animation: arc-assistant-bounce 0.6s ease-in-out infinite; }
.arc-assistant-robot[data-mood="speak"] .arc-assistant-eye { height: calc(6 * var(--u)); border-radius: calc(6 * var(--u)) calc(6 * var(--u)) calc(2 * var(--u)) calc(2 * var(--u)); }
.arc-assistant-robot[data-mood="happy"] .arc-assistant-shell { animation: arc-assistant-hop 0.5s ease-out 1; }
.arc-assistant-robot[data-mood="happy"] .arc-assistant-eye { height: calc(6 * var(--u)); border-radius: calc(6 * var(--u)) calc(6 * var(--u)) calc(2 * var(--u)) calc(2 * var(--u)); }
.arc-assistant-robot[data-mood="error"] .arc-assistant-shell { animation: arc-assistant-shake 0.4s ease-in-out 2; }
.arc-assistant-robot[data-mood="error"] .arc-assistant-eye { background: var(--app-error); height: calc(4 * var(--u)); }
.arc-assistant-robot[data-mood="error"] .arc-assistant-eye:first-child { transform: rotate(20deg); }
.arc-assistant-robot[data-mood="error"] .arc-assistant-eye:last-child { transform: rotate(-20deg); }
.arc-assistant-robot[data-mood="sleep"] .arc-assistant-shell { transform: scale(0.92, 0.84); animation: none; opacity: 0.85; }
.arc-assistant-robot[data-mood="sleep"] .arc-assistant-eye { height: calc(2 * var(--u)); }

/* While listening the robot follows the voice: --arc-voice (0..1) grows the body, eyes, and ring. */
.arc-assistant-robot[data-mood="listen"] .arc-assistant-shell {
  width: calc(var(--arc-robot-w) + (6 + 10 * var(--arc-voice, 0)) * var(--u));
  height: calc(var(--arc-robot-w) + (6 - 3 * var(--arc-voice, 0)) * var(--u));
  transform: rotate(calc(-6deg + 10deg * var(--arc-voice, 0)));
  transition: width 90ms ease-out, height 90ms ease-out, transform 120ms ease-out, border-radius 420ms var(--ease-standard);
}
.arc-assistant-robot[data-mood="listen"] .arc-assistant-eye {
  height: calc((12 + 6 * var(--arc-voice, 0)) * var(--u));
  transition: height 90ms ease-out, width 420ms var(--ease-standard), border-radius 420ms var(--ease-standard);
}
.arc-assistant-robot[data-mood="listen"] .arc-assistant-ring { inset: calc((-6 - 10 * var(--arc-voice, 0)) * var(--u)); opacity: calc(0.35 + 0.65 * var(--arc-voice, 0)); animation: none; transition: inset 90ms ease-out, opacity 90ms ease-out; }
@keyframes arc-assistant-breathe { 0%, 100% { transform: translateY(0); } 50% { transform: translateY(-2px); } }
@keyframes arc-assistant-listen { 0% { transform: scale(0.92); opacity: 0.9; } 100% { transform: scale(1.22); opacity: 0; } }
@keyframes arc-assistant-scan { 0%, 100% { transform: rotate(-45deg) translateX(-2px); } 50% { transform: rotate(-45deg) translateX(2px); } }
@keyframes arc-assistant-bounce { 0%, 100% { transform: scale(1, 1); } 50% { transform: scale(1.06, 0.92); } }
@keyframes arc-assistant-hop { 0% { transform: translateY(0); } 40% { transform: translateY(-6px); } 100% { transform: translateY(0); } }
@keyframes arc-assistant-shake { 0%, 100% { transform: translateX(0); } 25% { transform: translateX(-3px); } 75% { transform: translateX(3px); } }
@keyframes arc-assistant-pop { from { opacity: 0; transform: translateY(4px) scale(0.98); } to { opacity: 1; transform: none; } }

/* Bubble and chat box share the robot's look: soft, round, and in the robot's own colors. */
.arc-assistant-root { --arc-ink: var(--arc-robot-eye, var(--app-canvas)); --arc-fill: var(--arc-robot-body, var(--app-text)); --arc-spring: cubic-bezier(0.34, 1.56, 0.64, 1); }
.arc-assistant-box, .arc-assistant-bubble { position: absolute; pointer-events: auto; display: flex; flex-direction: column; font-size: var(--font-md); }
.arc-assistant-box[hidden], .arc-assistant-bubble[hidden], .arc-assistant-messages[hidden] { display: none; }

.arc-assistant-bubble {
  width: max-content; max-width: min(${BUBBLE_WIDTH}px, calc(100vw - 24px)); max-height: min(380px, calc(100vh - 24px));
  padding: 12px 16px; gap: var(--space-sm); cursor: pointer;
  background: var(--arc-fill); color: var(--arc-ink); border-radius: 22px;
  box-shadow: 0 10px 30px color-mix(in srgb, black 28%, transparent), 0 2px 6px color-mix(in srgb, black 18%, transparent);
  transform-origin: var(--arc-tail-x, calc(100% - 26px)) 100%;
  animation: arc-assistant-spring 420ms var(--arc-spring);
}
.arc-assistant-bubble[data-side="below"] { transform-origin: var(--arc-tail-x, calc(100% - 26px)) 0; }
.arc-assistant-bubble::after {
  content: ""; position: absolute; left: calc(var(--arc-tail-x, calc(100% - 26px)) - 8px); width: 16px; height: 16px; background: inherit; border-radius: 4px; transform: rotate(45deg);
}
.arc-assistant-bubble[data-side="above"]::after { bottom: -6px; }
.arc-assistant-bubble[data-side="below"]::after { top: -6px; }
.arc-assistant-bubble-close {
  position: absolute; top: -8px; right: -8px; width: 22px; height: 22px; min-width: 0; padding: 0; border-radius: 50%;
  background: var(--arc-ink); color: var(--arc-fill); border: none; opacity: 0; transform: scale(0.6);
  transition: opacity 160ms ease, transform 220ms var(--arc-spring);
}
.arc-assistant-bubble:hover .arc-assistant-bubble-close, .arc-assistant-bubble:focus-within .arc-assistant-bubble-close { opacity: 1; transform: scale(1); }
.arc-assistant-bubble-close:hover { background: var(--arc-ink); color: var(--arc-fill); }
.arc-assistant-bubble-body { position: relative; z-index: 1; overflow-y: auto; display: flex; flex-direction: column; gap: var(--space-sm); min-width: 40px; }
.arc-assistant-bubble .arc-assistant-msg.is-info, .arc-assistant-bubble .arc-assistant-row { color: color-mix(in srgb, var(--arc-ink) 65%, transparent); }
.arc-assistant-bubble .arc-assistant-msg.is-error { color: var(--arc-ink); font-weight: 500; }
.arc-assistant-bubble .arc-assistant-msg pre { background: color-mix(in srgb, var(--arc-ink) 10%, transparent); border: none; color: inherit; }
.arc-assistant-bubble .arc-assistant-dot { background: var(--arc-ink); }
.arc-assistant-bubble .arc-assistant-card { background: color-mix(in srgb, var(--arc-ink) 9%, transparent); border: none; border-radius: 16px; }
.arc-assistant-bubble .arc-assistant-card-detail { color: color-mix(in srgb, var(--arc-ink) 72%, transparent); }
.arc-assistant-bubble .arc-assistant-diff { background: color-mix(in srgb, var(--arc-ink) 10%, transparent); border-radius: 12px; }
.arc-assistant-bubble .action-button { border-radius: 999px; border: none; color: var(--arc-ink); background: color-mix(in srgb, var(--arc-ink) 12%, transparent); }
.arc-assistant-bubble .action-button:hover:not(:disabled) { background: color-mix(in srgb, var(--arc-ink) 20%, transparent); }
.arc-assistant-bubble .action-button--primary, .arc-assistant-bubble .action-button--primary:hover:not(:disabled) { background: var(--arc-ink); color: var(--arc-fill); }
.arc-assistant-bubble .arc-assistant-field-input { border: none; border-radius: 12px; background: color-mix(in srgb, var(--arc-ink) 10%, transparent); color: inherit; }
.arc-assistant-typing { display: inline-flex; gap: 5px; padding: 4px 2px; }
.arc-assistant-bubble-body > .arc-assistant-typing:only-child { align-self: center; justify-content: center; }
.arc-assistant-typing span { width: 7px; height: 7px; border-radius: 50%; background: currentColor; opacity: 0.35; animation: arc-assistant-dot 1s ease-in-out infinite; }
.arc-assistant-typing span:nth-child(2) { animation-delay: 0.14s; }
.arc-assistant-typing span:nth-child(3) { animation-delay: 0.28s; }
@keyframes arc-assistant-dot { 0%, 70%, 100% { opacity: 0.35; transform: translateY(0); } 35% { opacity: 1; transform: translateY(-3px); } }
@keyframes arc-assistant-spring { from { opacity: 0; transform: scale(0.6) translateY(8px); } to { opacity: 1; transform: none; } }

.arc-assistant-box {
  width: min(${CHAT_SIZE.width}px, calc(100vw - 24px)); max-height: min(${CHAT_SIZE.height}px, calc(100vh - 24px)); overflow: hidden;
  background: var(--app-raised); color: var(--app-text); border-radius: 24px;
  border: 1px solid color-mix(in srgb, var(--app-border) 60%, transparent);
  box-shadow: 0 16px 40px color-mix(in srgb, black 30%, transparent), 0 2px 8px color-mix(in srgb, black 16%, transparent);
  animation: arc-assistant-spring 380ms var(--arc-spring);
}
.arc-assistant-box[data-anchor="pointer"] { transform-origin: 0 0; }
.arc-assistant-box[data-anchor="robot"] { transform-origin: calc(100% - 26px) 100%; }
.arc-assistant-messages { flex: 1; min-width: 0; overflow-x: hidden; overflow-y: auto; padding: 16px 16px 4px; display: flex; flex-direction: column; gap: 10px; }
.arc-assistant-messages:empty { display: none; }
.arc-assistant-msg { min-width: 0; max-width: 100%; box-sizing: border-box; line-height: var(--leading-normal); overflow-wrap: anywhere; }
.arc-assistant-msg p { margin: 0 0 var(--space-xs); white-space: pre-wrap; }
.arc-assistant-msg p:last-child { margin-bottom: 0; }
.arc-assistant-box .arc-assistant-msg.is-user {
  align-self: flex-end; max-width: 82%; padding: 8px 14px; border-radius: 18px 18px 6px 18px;
  background: var(--arc-fill); color: var(--arc-ink); white-space: pre-wrap;
}
.arc-assistant-box .arc-assistant-msg.is-assistant { align-self: flex-start; max-width: 92%; padding: 8px 14px; border-radius: 18px 18px 18px 6px; background: color-mix(in srgb, var(--app-text) 7%, transparent); }
.arc-assistant-msg.is-info { color: var(--app-muted); font-size: var(--font-sm); }
.arc-assistant-msg.is-error { color: var(--app-error); font-size: var(--font-sm); }
.arc-assistant-msg pre { margin: var(--space-xs) 0; padding: 10px 12px; border-radius: 12px; background: color-mix(in srgb, var(--app-canvas) 70%, transparent); overflow-x: auto; font-family: var(--font-code); font-size: var(--font-sm); }
.arc-assistant-msg code { font-family: var(--font-code); font-size: 0.95em; }
.arc-assistant-row { display: flex; align-items: center; gap: 6px; color: var(--app-muted); font-size: var(--font-sm); }
.arc-assistant-dot { width: 6px; height: 6px; border-radius: 50%; background: currentColor; flex: none; animation: arc-assistant-dot 1s ease-in-out infinite; }
.arc-assistant-card { border-radius: 16px; background: var(--app-surface); padding: 12px; display: flex; flex-direction: column; gap: var(--space-sm); cursor: default; min-width: min(260px, 100%); box-sizing: border-box; }
.arc-assistant-card-title { font-weight: 600; }
.arc-assistant-card-detail { color: var(--app-secondary); white-space: pre-wrap; overflow-wrap: anywhere; font-size: var(--font-sm); }
.arc-assistant-actions { display: flex; flex-wrap: wrap; gap: var(--space-sm); justify-content: flex-end; align-items: center; }
.arc-assistant-diff { max-height: 200px; overflow: auto; padding: 6px 0; font-family: var(--font-code); font-size: var(--font-sm); }
.arc-assistant-diff div { padding: 0 10px; white-space: pre; }
.arc-assistant-diff .is-add { background: color-mix(in srgb, var(--app-success) 22%, transparent); }
.arc-assistant-diff .is-remove { background: color-mix(in srgb, var(--app-error) 22%, transparent); }
.arc-assistant-check { display: flex; align-items: center; gap: var(--space-xs); font-size: var(--font-sm); }
.arc-assistant-composer { display: flex; align-items: flex-end; gap: 8px; padding: 8px 8px 8px 16px; }
.arc-assistant-input {
  flex: 1; min-width: 0; min-height: 34px; max-height: 140px; resize: none; overflow-x: hidden; padding: 7px 0;
  border: none; background: transparent; color: var(--app-text); font: inherit; line-height: var(--leading-normal); outline: none;
}
.arc-assistant-input::placeholder { color: var(--app-muted); }
.arc-assistant-send {
  flex: none; width: 34px; height: 34px; padding: 0; display: grid; place-items: center; border: none; border-radius: 50%;
  background: var(--arc-fill); color: var(--arc-ink); cursor: pointer;
  transition: transform 220ms var(--arc-spring), opacity 160ms ease;
}
.arc-assistant-send:hover { transform: scale(1.08); }
.arc-assistant-send:active { transform: scale(0.94); }
.arc-assistant-send:focus-visible { outline: 2px solid var(--app-focus-ring); outline-offset: 2px; }
.arc-assistant-send.is-empty { opacity: 0.35; transform: scale(0.9); }
.arc-assistant-field-input {
  min-height: var(--control-height-md); padding: 0 10px; border-radius: 12px; border: 1px solid var(--app-border);
  background: var(--app-input); color: var(--app-text); font: inherit;
}
.arc-assistant-field-input:focus-visible { outline: 2px solid var(--app-focus-ring); outline-offset: -1px; }
.arc-assistant-listening { padding: 10px 16px 0; color: var(--app-secondary); font-size: var(--font-sm); }
.arc-assistant-listening[hidden] { display: none; }

.arc-assistant-panel { height: 100%; overflow: auto; background: var(--app-canvas); color: var(--app-text); font-family: var(--font-ui); font-size: var(--font-md); }
.arc-assistant-panel-header {
  position: sticky; top: 0; z-index: 1; display: flex; align-items: center; gap: var(--space-sm); min-height: 48px; padding: 0 var(--space-xl);
  background: var(--app-surface); border-bottom: 1px solid var(--app-border); box-sizing: border-box;
}
.arc-assistant-panel-header .arc-assistant-svg { color: var(--app-secondary); }
.arc-assistant-panel-title { flex: 1; font-size: var(--font-lg); font-weight: 500; }
.arc-assistant-panel-body { max-width: 760px; margin: 0 auto; padding: var(--space-2xl) var(--space-xl) var(--space-3xl); box-sizing: border-box; }
.arc-assistant-section-head { display: flex; align-items: center; gap: var(--space-sm); margin-bottom: var(--space-md); }
.arc-assistant-section-head .settings-section-title { flex: 1; margin: 0; }
.arc-assistant-panel .settings-card { overflow: visible; }
.arc-assistant-panel .settings-card > :first-child { border-top-left-radius: inherit; border-top-right-radius: inherit; }
.arc-assistant-panel .settings-card > :last-child { border-bottom-left-radius: inherit; border-bottom-right-radius: inherit; }
.arc-assistant-panel .settings-row .theme-color-popover { left: auto; right: 0; z-index: var(--z-popover); }
.arc-assistant-size { display: flex; align-items: center; gap: var(--space-sm); width: 100%; }
.arc-assistant-size input { flex: 1; }
.arc-assistant-size output { min-width: 3ch; text-align: right; color: var(--app-secondary); font-variant-numeric: tabular-nums; }
.plugin-view-host:has(> .arc-assistant-panel) { padding: 0; overflow: hidden; }
.arc-assistant-settings { margin-top: var(--space-3xl); }
.arc-assistant-chat-row { cursor: pointer; }
.arc-assistant-chat-row:hover { background: var(--app-hover); }
.arc-assistant-chat-row:focus-visible { outline: 2px solid var(--app-focus-ring); outline-offset: -2px; }
.arc-assistant-chat-row.is-active .settings-row-title::after { content: " · Active"; color: var(--app-accent); font-weight: 400; }
.arc-assistant-chat-row .settings-row-control { width: auto; }
.arc-assistant-empty { padding: var(--space-xl); color: var(--app-muted); text-align: center; }
.arc-assistant-control { display: flex; justify-content: flex-end; gap: var(--space-sm); width: 100%; }
.arc-assistant-control .arc-select { width: 100%; }
.arc-assistant-svg { display: inline-flex; }

@media (prefers-reduced-motion: reduce) {
  .arc-assistant-shell, .arc-assistant-eye, .arc-assistant-eyes, .arc-assistant-ring, .arc-assistant-bubble, .arc-assistant-box, .arc-assistant-typing span, .arc-assistant-dot, .arc-assistant-send { animation: none !important; transition: none !important; }
  .arc-assistant-robot[data-mood="listen"] .arc-assistant-ring { opacity: 1; }
}
`;

const ICONS = {
  send: '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 19V5M5 12l7-7 7 7"/></svg>',
  stop: '<svg viewBox="0 0 24 24" width="15" height="15" fill="currentColor" aria-hidden="true"><rect x="7" y="7" width="10" height="10" rx="2"/></svg>',
  trash: '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 6h18M8 6V4h8v2M19 6l-1 14H6L5 6"/></svg>',
  close: '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18"/></svg>',
  robot: '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round" aria-hidden="true"><rect x="4" y="4" width="16" height="16" rx="5.5"/><rect x="8.5" y="9.5" width="2" height="4" rx="0.8" fill="currentColor" stroke="none"/><rect x="13.5" y="9.5" width="2" height="4" rx="0.8" fill="currentColor" stroke="none"/></svg>',
};

// ---------- DOM helpers ----------

function el(tag, attributes = {}, children = []) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(attributes)) {
    if (value === undefined || value === null || value === false) continue;
    if (key === "className") node.className = value;
    else if (key === "text") node.textContent = value;
    else if (key === "html") node.innerHTML = value;
    else if (key.startsWith("on")) node.addEventListener(key.slice(2).toLowerCase(), value);
    else node.setAttribute(key, value === true ? "" : String(value));
  }
  for (const child of [].concat(children)) if (child) node.append(child);
  return node;
}

/** Arc's Button markup (`action-button`), so the plugin matches the app's controls. */
function actionButton(label, onClick, { variant = "secondary", small = true } = {}) {
  return el("button", {
    type: "button",
    className: `action-button action-button--${variant}${small ? " action-button--sm" : ""}`,
    onClick,
  }, el("span", { className: "ui-button-content", text: label }));
}

/** Arc's IconButton markup (`icon-button`). */
function iconButton(label, icon, onClick, { small = false } = {}) {
  return el("button", {
    type: "button",
    className: `icon-button icon-button--ghost${small ? " icon-button--sm" : ""}`,
    "aria-label": label,
    title: label,
    html: ICONS[icon],
    onClick,
  });
}

function renderRichText(container, text) {
  container.replaceChildren();
  for (const block of parseMarkdownBlocks(text)) {
    if (block.type === "code") {
      container.append(el("pre", {}, el("code", { text: block.text })));
      continue;
    }
    for (const paragraph of block.text.split(/\n{2,}/)) {
      if (!paragraph.trim()) continue;
      const node = el("p");
      for (const [index, part] of paragraph.split("`").entries()) {
        node.append(index % 2 ? el("code", { text: part }) : document.createTextNode(part));
      }
      container.append(node);
    }
  }
}

function toolSummary(item) {
  return String(item.name || "tool").replace(/^mcp__arc__|^arc_arc_|^arc[:_]/, "").replaceAll("_", " ");
}

// ---------- Plugin ----------

export function activate(api) {
  const config = () => ({
    allowSpeech: api.configuration.get("allowSpeech", false),
    confirmSpeech: api.configuration.get("confirmSpeech", true),
    autoMode: api.configuration.get("autoMode", false),
    ...Object.fromEntries(CAPABILITIES.map((capability) => [`permission.${capability}`, api.configuration.get(`permission.${capability}`, "ask")])),
  });
  const talkMode = () => (api.configuration.get("talkMode", "hold") === "toggle" ? "toggle" : "hold");
  const shortcutFor = (name) => api.configuration.get(`shortcut.${name}`, DEFAULT_SHORTCUTS[name]) || "";

  api.configuration.register({
    id: "settings",
    title: "Arc Assistant",
    properties: {
      showRobot: { type: "boolean", default: true, description: "Show the floating robot." },
      robotSize: { type: "number", minimum: ROBOT_SCALE.min, maximum: ROBOT_SCALE.max, default: 1, description: "Robot size." },
      robotShape: { type: "string", enum: ROBOT_SHAPES.map((shape) => shape.value), default: "square", description: "Robot body shape." },
      robotColorMode: { type: "string", enum: ["theme", "accent", "custom"], default: "theme", description: "Match the theme, use the accent color, or a custom color." },
      robotColor: { type: "string", default: DEFAULT_ROBOT_COLOR, description: "Custom robot color (hex)." },
      followSelection: { type: "boolean", default: false, description: "The robot follows the mouse while you select text." },
      autoMode: { type: "boolean", default: false, description: "Auto mode: the assistant acts without asking for permission." },
      talkMode: { type: "string", enum: ["hold", "toggle"], default: "hold", description: "Hold the talk shortcut, or press it to start and again to stop." },
      confirmSpeech: { type: "boolean", default: true, description: "Put the speech transcript in the chat box for editing before it is sent." },
      allowSpeech: { type: "boolean", default: false, description: "Let the assistant use the microphone (speech to text must also be on)." },
      "shortcut.ask": { type: "string", default: DEFAULT_SHORTCUTS.ask, description: "Shortcut that opens the chat box." },
      "shortcut.talk": { type: "string", default: DEFAULT_SHORTCUTS.talk, description: "Hold-to-talk shortcut." },
      ...Object.fromEntries(CAPABILITIES.map((capability) => [`permission.${capability}`, {
        type: "string",
        enum: ["ask", "always"],
        default: "ask",
        description: `${CAPABILITY_LABELS[capability]}: ask every time or always allow.`,
      }])),
    },
  });

  api.ui.addStyles(CSS);
  api.icons.register("assistant", ICONS.robot);
  api.ui.registerAction({ id: "open", label: "Arc Assistant", title: "Arc Assistant", icon: "assistant", onClick: () => api.app.openPanel("assistant") });

  const workspace = () => api.app.getState().workspace || "";
  const chatListeners = new Set();
  const settingsListeners = new Set();

  // ----- Own chat history (per workspace, in plugin storage) -----
  const chatsKey = () => `chats:${workspace()}`;
  const loadChats = () => {
    const stored = api.storage.get(chatsKey(), null);
    return stored && Array.isArray(stored.chats) ? stored : { activeId: null, chats: [] };
  };
  const saveChats = (data) => {
    data.chats = data.chats
      .toSorted((a, b) => b.updatedAt.localeCompare(a.updatedAt))
      .slice(0, MAX_CHATS)
      .map((chat) => ({ ...chat, messages: chat.messages.slice(-MAX_MESSAGES) }));
    api.storage.set(chatsKey(), data);
    chatListeners.forEach((listener) => listener());
  };
  const activeChat = () => {
    const data = loadChats();
    return data.chats.find((chat) => chat.id === data.activeId) ?? null;
  };
  const ensureActiveChat = () => {
    const existing = activeChat();
    if (existing) return existing;
    const now = new Date().toISOString();
    const chat = { id: newId("chat"), title: "New chat", createdAt: now, updatedAt: now, messages: [] };
    const data = loadChats();
    data.chats.push(chat);
    data.activeId = chat.id;
    saveChats(data);
    return chat;
  };
  const updateChat = (chatId, change) => {
    const data = loadChats();
    const chat = data.chats.find((entry) => entry.id === chatId);
    if (!chat) return;
    change(chat);
    chat.updatedAt = new Date().toISOString();
    saveChats(data);
  };
  const recordMessage = (chatId, message) => updateChat(chatId, (chat) => {
    const text = message.text.length > MAX_MESSAGE_CHARS ? `${message.text.slice(0, MAX_MESSAGE_CHARS)}…` : message.text;
    const index = chat.messages.findIndex((entry) => entry.id === message.id);
    const next = { ...message, text };
    if (index >= 0) chat.messages[index] = next;
    else chat.messages.push(next);
    if (message.role === "user" && chat.title === "New chat") chat.title = chatTitle(message.text);
  });

  // Provider chats are hidden and live only while Arc runs: assistant chat id -> provider thread id.
  const providerThreads = new Map();
  const forgetProviderThread = (chatId) => {
    const threadId = providerThreads.get(chatId);
    providerThreads.delete(chatId);
    if (threadId) void api.agents.delete(threadId).catch(() => undefined);
  };

  // ----- Overlay: robot, chat box, and speech bubble -----
  const root = el("div", { className: "arc-assistant-root" });
  const eyes = el("div", { className: "arc-assistant-eyes" }, [el("span", { className: "arc-assistant-eye" }), el("span", { className: "arc-assistant-eye" })]);
  const robot = el("button", {
    type: "button",
    className: "arc-assistant-robot",
    "aria-label": "Arc Assistant",
    "aria-haspopup": "dialog",
    "aria-expanded": "false",
  }, el("span", { className: "arc-assistant-shell" }, [el("span", { className: "arc-assistant-ring" }), eyes]));

  const messages = el("div", { className: "arc-assistant-messages", role: "log", "aria-label": "Assistant conversation" });
  const listening = el("div", { className: "arc-assistant-listening", "aria-live": "polite", hidden: true });
  const input = el("textarea", { className: "arc-assistant-input", rows: "1", placeholder: "Ask Arc Assistant…", "aria-label": "Message Arc Assistant" });
  const sendButton = el("button", { type: "button", className: "arc-assistant-send is-empty", "aria-label": "Send", title: "Send", html: ICONS.send, onClick: () => void submit() });
  const box = el("div", { className: "arc-assistant-box", role: "dialog", "aria-label": "Arc Assistant", hidden: true }, [
    messages,
    listening,
    el("div", { className: "arc-assistant-composer" }, [input, sendButton]),
  ]);
  const bubbleBody = el("div", { className: "arc-assistant-bubble-body", role: "status", "aria-live": "polite" });
  const bubbleClose = iconButton("Dismiss", "close", (event) => { event.stopPropagation(); hideBubble(); }, { small: true });
  bubbleClose.classList.add("arc-assistant-bubble-close");
  const bubble = el("div", { className: "arc-assistant-bubble", hidden: true, title: "Click to see the chat" }, [bubbleClose, bubbleBody]);
  root.append(box, bubble, robot);
  document.body.append(root);
  api.disposables.add(() => root.remove());

  let robotSize = robotBoxSize(api.configuration.get("robotSize", 1));
  const applyLook = () => {
    robot.dataset.shape = api.configuration.get("robotShape", "square");
    const palette = robotPalette(api.configuration.get("robotColorMode", "theme"), api.configuration.get("robotColor", DEFAULT_ROBOT_COLOR), api.themes.getColors());
    root.style.setProperty("--arc-robot-body", palette.body);
    root.style.setProperty("--arc-robot-eye", palette.eye);
    const scale = Math.min(ROBOT_SCALE.max, Math.max(ROBOT_SCALE.min, Number(api.configuration.get("robotSize", 1)) || 1));
    robotSize = robotBoxSize(scale);
    robot.style.width = `${robotSize.width}px`;
    robot.style.height = `${robotSize.height}px`;
    robot.style.setProperty("--arc-robot-scale", String(scale));
    if (drawn) placeRobot();
    robot.title = `Arc Assistant. ${api.keybindings.format(shortcutFor("ask"))} to ask, ${talkMode() === "toggle" ? "press" : "hold"} ${api.keybindings.format(shortcutFor("talk"))} to talk. Drag to move, double-click to recenter.`;
  };
  const applyVisibility = () => root.classList.toggle("is-hidden", !api.configuration.get("showRobot", true));
  api.themes.onChanged(() => applyLook());

  // Home is where the user put the robot; the drawn spot can glide away while following a selection.
  let home = api.storage.get("position", null);
  let drawn = null;
  let followTarget = null;
  let dragTarget = null;
  let glideFrame = 0;
  const drawRobot = (point) => {
    drawn = point;
    robot.style.left = `${point.x}px`;
    robot.style.top = `${point.y}px`;
    placeOverlays();
  };
  const placeRobot = () => {
    home = clampPosition(home ?? defaultPosition(viewport(), robotSize), viewport(), robotSize);
    if (!followTarget) drawRobot(home);
  };
  const glide = () => {
    if (glideFrame) return;
    const step = () => {
      const target = dragTarget ?? followTarget ?? home;
      const ease = dragTarget ? 0.28 : 0.16;
      const next = reducedMotion.matches ? target : { x: drawn.x + (target.x - drawn.x) * ease, y: drawn.y + (target.y - drawn.y) * ease };
      const done = Math.hypot(target.x - next.x, target.y - next.y) < 0.5;
      robot.style.setProperty("--arc-robot-tilt", `${Math.max(-16, Math.min(16, (target.x - drawn.x) * 0.5)).toFixed(1)}deg`);
      drawRobot(done ? target : next);
      robot.classList.toggle("is-following", Boolean(followTarget) && !dragTarget);
      glideFrame = done ? 0 : requestAnimationFrame(step);
    };
    glideFrame = requestAnimationFrame(step);
  };
  api.disposables.add(() => { if (glideFrame) cancelAnimationFrame(glideFrame); });

  // ----- Mood -----
  const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
  let mood = "idle";
  let moodTimer = 0;
  const setMood = (next, { revertAfter } = {}) => {
    mood = next;
    robot.dataset.mood = next;
    if (next !== "idle") eyes.style.transform = "";
    if (moodTimer) api.timers.clearTimeout(moodTimer);
    moodTimer = revertAfter ? api.timers.setTimeout(() => setMood("idle"), revertAfter) : 0;
  };
  const scheduleBlink = () => {
    api.timers.setTimeout(() => {
      if (!reducedMotion.matches && (mood === "idle" || mood === "happy")) {
        robot.classList.add("is-blinking");
        api.timers.setTimeout(() => robot.classList.remove("is-blinking"), 130);
      }
      scheduleBlink();
    }, 2600 + Math.random() * 3400);
  };
  let pointer = null;
  let lookFrame = 0;
  let pointerDown = false;
  let editorSelecting = false;
  const lookAtPointer = () => {
    if (reducedMotion.matches || lookFrame || mood !== "idle" || !pointer) return;
    lookFrame = requestAnimationFrame(() => {
      lookFrame = 0;
      const rect = robot.getBoundingClientRect();
      const dx = pointer.x - (rect.left + rect.width / 2);
      const dy = pointer.y - (rect.top + rect.height / 2);
      const distance = Math.max(1, Math.hypot(dx, dy));
      const reach = Math.min(1, distance / 240);
      eyes.style.transform = `translate(${((dx / distance) * 4 * reach).toFixed(1)}px, ${((dy / distance) * 3 * reach).toFixed(1)}px)`;
    });
  };
  const onPointerMove = (event) => {
    pointer = { x: event.clientX, y: event.clientY };
    lookAtPointer();
    if (pointerDown && editorSelecting && !drag && api.configuration.get("followSelection", false)) {
      followTarget = clampPosition(followPoint(pointer), viewport(), robotSize);
      glide();
    }
  };
  const onPointerDown = (event) => {
    pointerDown = event.button === 0 && Boolean(event.target?.closest?.(".monaco-editor"));
  };
  const onPointerUp = () => { pointerDown = false; };
  window.addEventListener("pointermove", onPointerMove, { passive: true, capture: true });
  window.addEventListener("pointerdown", onPointerDown, { capture: true });
  window.addEventListener("pointerup", onPointerUp, { capture: true });
  api.disposables.add(() => {
    window.removeEventListener("pointermove", onPointerMove, { capture: true });
    window.removeEventListener("pointerdown", onPointerDown, { capture: true });
    window.removeEventListener("pointerup", onPointerUp, { capture: true });
    if (lookFrame) cancelAnimationFrame(lookFrame);
  });
  api.editor.onSelectionChanged((context) => {
    editorSelecting = Boolean(context && context.selection && context.selection.from !== context.selection.to);
    if (!editorSelecting && followTarget) {
      followTarget = null;
      glide();
    }
  });
  api.timers.setInterval(() => {
    const idle = api.window.getIdleTime() > SLEEP_AFTER_MS;
    if (idle && mood === "idle" && box.hidden && bubble.hidden) setMood("sleep");
    else if (!idle && mood === "sleep") setMood("idle");
  }, 5000);

  // ----- Chat box and bubble placement -----
  const placeOverlays = () => {
    if (!drawn) return;
    if (!box.hidden) {
      const size = sizeOf(box, { width: CHAT_SIZE.width, height: 120 });
      const point = box.dataset.anchor === "robot"
        ? placeBesideRobot(drawn, size, viewport(), 10, robotSize)
        : placeBox(box.dataset.point ? JSON.parse(box.dataset.point) : { x: 0, y: 0 }, size, viewport());
      box.style.left = `${point.x}px`;
      box.style.top = `${point.y}px`;
    }
    if (!bubble.hidden) {
      const size = sizeOf(bubble, { width: BUBBLE_WIDTH, height: 60 });
      const point = placeBesideRobot(drawn, size, viewport(), 14, robotSize);
      bubble.dataset.side = point.y < drawn.y ? "above" : "below";
      bubble.style.setProperty("--arc-tail-x", `${bubbleTailX(drawn.x + robotSize.width / 2 - point.x, size.width)}px`);
      bubble.style.left = `${point.x}px`;
      bubble.style.top = `${point.y}px`;
    }
  };
  const onResize = () => placeRobot();
  window.addEventListener("resize", onResize);
  api.disposables.add(() => window.removeEventListener("resize", onResize));
  const overlayObserver = new ResizeObserver(() => placeOverlays());
  overlayObserver.observe(box);
  overlayObserver.observe(bubble);
  api.disposables.add(() => overlayObserver.disconnect());

  let attached = null;
  const renderedChat = { id: null };
  const openBox = (anchor, { context, history = false } = {}) => {
    attached = context ?? null;
    input.placeholder = contextPlaceholder(attached);
    messages.hidden = !history;
    if (history) {
      if (renderedChat.id !== activeChat()?.id) renderChat();
      hideBubble();
    }
    box.hidden = false;
    box.dataset.anchor = anchor;
    if (anchor === "pointer") box.dataset.point = JSON.stringify(pointer ?? { x: window.innerWidth / 2 - CHAT_SIZE.width / 2, y: window.innerHeight / 3 });
    robot.setAttribute("aria-expanded", "true");
    if (mood === "sleep") setMood("idle");
    placeOverlays();
    if (history) scrollDown();
    input.focus();
  };
  const closeBox = () => {
    if (box.hidden) return;
    box.hidden = true;
    robot.setAttribute("aria-expanded", "false");
  };
  box.addEventListener("keydown", (event) => {
    if (event.key === "Escape") {
      event.stopPropagation();
      closeBox();
      return;
    }
    if (event.key !== "Tab") return;
    const focusable = [...box.querySelectorAll("button, textarea, select, input")].filter((node) => !node.disabled && node.offsetParent !== null);
    if (!focusable.length) return;
    const first = focusable[0];
    const last = focusable.at(-1);
    if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
    else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
  });
  const onDocumentPointer = (event) => {
    if (box.hidden || box.contains(event.target) || robot.contains(event.target) || bubble.contains(event.target)) return;
    if (!input.value.trim()) closeBox();
  };
  document.addEventListener("pointerdown", onDocumentPointer, true);
  api.disposables.add(() => document.removeEventListener("pointerdown", onDocumentPointer, true));
  input.addEventListener("keydown", (event) => {
    if (event.key === "Enter" && !event.shiftKey && !event.isComposing) {
      event.preventDefault();
      void submit();
    }
  });
  input.addEventListener("input", () => {
    sendButton.classList.toggle("is-empty", !input.value.trim());
    input.style.height = "auto";
    input.style.height = `${Math.min(input.scrollHeight, 140)}px`;
  });

  // ----- Speech bubble -----
  let bubbleTimer = 0;
  let bubbleReplyNode = null;
  let bubbleStatusNode = null;
  const pendingCards = () => bubbleBody.querySelector(".arc-assistant-card") !== null;
  const showBubble = () => {
    if (bubbleTimer) { api.timers.clearTimeout(bubbleTimer); bubbleTimer = 0; }
    root.classList.remove("is-hidden");
    bubble.hidden = false;
    placeOverlays();
  };
  const hideBubble = () => {
    if (bubbleTimer) { api.timers.clearTimeout(bubbleTimer); bubbleTimer = 0; }
    bubble.hidden = true;
    applyVisibility();
  };
  const scheduleBubbleHide = () => {
    if (bubbleTimer) api.timers.clearTimeout(bubbleTimer);
    const length = bubbleReplyNode?.textContent?.length ?? 0;
    bubbleTimer = api.timers.setTimeout(() => {
      bubbleTimer = 0;
      if (running || pendingCards() || bubble.matches(":hover, :focus-within")) scheduleBubbleHide();
      else hideBubble();
    }, Math.min(BUBBLE_MAX_MS, BUBBLE_MIN_MS + length * 35));
  };
  const resetBubble = () => {
    bubbleBody.replaceChildren();
    bubbleReplyNode = null;
    bubbleStatusNode = null;
  };
  const addBubbleNode = (node) => {
    showBubble();
    bubbleBody.append(node);
    bubbleBody.scrollTop = bubbleBody.scrollHeight;
    placeOverlays();
    return node;
  };
  const setBubbleStatus = (node) => {
    bubbleStatusNode?.remove();
    bubbleStatusNode = node;
    if (node) addBubbleNode(node);
  };
  const typing = () => el("div", { className: "arc-assistant-typing", "aria-label": "Thinking" }, [el("span"), el("span"), el("span")]);
  const bubbleReply = (text) => {
    if (!bubbleReplyNode) {
      bubbleReplyNode = el("div", { className: "arc-assistant-msg is-assistant" });
      if (bubbleStatusNode) bubbleBody.insertBefore(bubbleReplyNode, bubbleStatusNode);
      else addBubbleNode(bubbleReplyNode);
    }
    renderRichText(bubbleReplyNode, text);
    showBubble();
    bubbleBody.scrollTop = bubbleBody.scrollHeight;
  };
  const addCard = (card) => addBubbleNode(card);
  const dropCard = (card) => {
    card.remove();
    if (!running && !pendingCards()) scheduleBubbleHide();
  };
  const say = (text, kind = "info") => {
    const node = addBubbleNode(el("div", { className: `arc-assistant-msg is-${kind}`, text }));
    if (!running) scheduleBubbleHide();
    return node;
  };
  bubble.addEventListener("click", (event) => {
    if (event.target.closest("button, input, select, textarea, .arc-assistant-card, .arc-select-menu")) return;
    openBox("robot", { history: true });
  });

  // ----- Drag -----
  let drag = null;
  robot.addEventListener("pointerdown", (event) => {
    if (event.button !== 0) return;
    robot.setPointerCapture(event.pointerId);
    drag = { id: event.pointerId, startX: event.clientX, startY: event.clientY, originX: drawn.x, originY: drawn.y, moved: false };
  });
  robot.addEventListener("pointermove", (event) => {
    if (!drag || drag.id !== event.pointerId) return;
    const dx = event.clientX - drag.startX;
    const dy = event.clientY - drag.startY;
    if (!drag.moved && Math.hypot(dx, dy) < 4) return;
    drag.moved = true;
    followTarget = null;
    robot.classList.add("is-dragging");
    dragTarget = {
      x: Math.min(Math.max(0, drag.originX + dx), window.innerWidth - robotSize.width),
      y: Math.min(Math.max(0, drag.originY + dy), window.innerHeight - robotSize.height),
    };
    glide();
  });
  const endDrag = (event) => {
    if (!drag || drag.id !== event.pointerId) return;
    const moved = drag.moved;
    drag = null;
    robot.dataset.dragged = moved ? "true" : "";
    if (!moved) return;
    robot.classList.remove("is-dragging");
    home = clampPosition(dragTarget ?? drawn, viewport(), robotSize);
    dragTarget = null;
    api.storage.set("position", home);
    glide();
  };
  robot.addEventListener("pointerup", endDrag);
  robot.addEventListener("pointercancel", endDrag);
  robot.addEventListener("click", () => {
    if (robot.dataset.dragged === "true") { robot.dataset.dragged = ""; return; }
    if (mood === "listen" && talkHeld) { releaseTalk(); return; }
    if (!box.hidden && !messages.hidden) closeBox();
    else openBox("robot", { history: true });
  });
  robot.addEventListener("dblclick", () => recenter());
  const recenter = () => {
    home = defaultPosition(viewport(), robotSize);
    followTarget = null;
    api.storage.set("position", home);
    placeRobot();
  };

  // ----- History messages -----
  const rows = new Map();
  const scrollDown = () => { messages.scrollTop = messages.scrollHeight; };
  const renderMessage = (message) => {
    let node = rows.get(message.id);
    if (!node) {
      node = el("div", { className: `arc-assistant-msg is-${message.role}` });
      rows.set(message.id, node);
      messages.append(node);
    }
    if (message.role === "assistant") renderRichText(node, message.text);
    else node.textContent = message.text;
    scrollDown();
  };
  const renderChat = () => {
    rows.clear();
    messages.replaceChildren();
    const chat = activeChat();
    renderedChat.id = chat?.id ?? null;
    for (const message of chat?.messages ?? []) renderMessage(message);
  };

  // ----- Brain: hidden provider chat per assistant chat -----
  let currentThread = null;
  let unsubscribe = null;
  let running = false;
  let runChatId = null;
  const mcpAttached = new Set();
  const permissionMode = () => (config().autoMode ? "yolo" : "supervised");

  const chosenProvider = async () => {
    const providers = (await api.agents.providers()).filter((provider) => provider.kind === "protocol");
    if (!providers.length) throw new Error("No Agents provider is set up. Open Agents to add one and log in.");
    const saved = api.storage.get("providerInstanceId", "");
    if (saved && providers.some((provider) => provider.id === saved)) return saved;
    const status = await api.agents.providerStatus().catch(() => null);
    if (status?.instanceId && providers.some((provider) => provider.id === status.instanceId)) return status.instanceId;
    const enabled = api.settings.get().agentEnabledProviderIds || [];
    return (providers.find((provider) => enabled.includes(provider.id)) ?? providers[0]).id;
  };

  const ensureProvider = async (providerInstanceId) => {
    const current = await api.agents.providerStatus();
    if (current.running && current.instanceId === providerInstanceId) return;
    if (current.running && current.activeRuns > 0) {
      throw new Error("Another Agents provider is busy. Wait for its chats to finish, or pick that provider in the Assistant tab.");
    }
    const started = await api.agents.startProvider(providerInstanceId);
    if (!started.running) throw new Error(started.error || "The provider did not start. Check Agents for login steps.");
  };

  const attachTools = async (threadId) => {
    if (mcpAttached.has(threadId)) return;
    for (let attempt = 0; attempt < 30; attempt += 1) {
      const exposure = api.mcp.getExposure();
      if (exposure.pluginServerUrl && exposure.authorization) {
        await api.agents.setMcpServers(threadId, [{ name: SERVER_NAME, type: "http", url: exposure.pluginServerUrl, headers: { Authorization: exposure.authorization } }]);
        mcpAttached.add(threadId);
        return;
      }
      await delay(api, 100);
    }
    say("Arc tools are unavailable right now, so I can only chat.");
  };

  const subscribe = (threadId) => {
    unsubscribe?.();
    unsubscribe = api.agents.subscribe(threadId, {
      onItem: (item) => {
        if (item.subagentId || !runChatId) return;
        if (item.kind === "assistant") {
          const message = { id: item.id, role: "assistant", text: item.text || "", at: item.createdAt };
          bubbleReply(message.text);
          if (runChatId === renderedChat.id) renderMessage(message);
          recordMessage(runChatId, message);
          if (running) setMood("speak");
        } else if (item.kind === "tool") {
          const state = item.status === "failed" ? "failed" : item.status === "success" ? "success" : "running";
          setBubbleStatus(state === "running"
            ? el("div", { className: "arc-assistant-row is-running" }, [el("span", { className: "arc-assistant-dot" }), el("span", { text: toolSummary(item) })])
            : typing());
          if (running) setMood("think");
        } else if (item.kind === "error") {
          say(item.text || item.message || "Something went wrong.", "error");
        } else if (item.kind === "info" && item.text) {
          say(item.text);
        }
      },
      onRun: (run) => {
        if (run.status === "running" || run.status === "starting" || run.status === "waiting") {
          running = true;
          if (mood !== "speak" && mood !== "listen") setMood("think");
          return;
        }
        running = false;
        runChatId = null;
        setBubbleStatus(null);
        if (run.status === "failed") {
          setMood("error", { revertAfter: 4000 });
          say(run.error || "Something went wrong.", "error");
        } else {
          setMood("happy", { revertAfter: 1400 });
          if (!bubbleReplyNode && !pendingCards()) hideBubble();
        }
        scheduleBubbleHide();
      },
      onApproval: (approval) => renderProviderApproval(approval),
      onQuestion: (question) => renderProviderQuestion(question),
      onDeleted: () => {
        for (const [chatId, threadId] of providerThreads) if (threadId === currentThread?.id) providerThreads.delete(chatId);
        currentThread = null;
      },
    });
  };

  /** The hidden provider chat for `chat`, created on first use. `fresh` means it has not seen earlier messages. */
  const ensureThread = async (chat) => {
    const folder = workspace();
    if (!folder) throw new Error("Open a folder to chat.");
    const providerInstanceId = await chosenProvider();
    let threadId = providerThreads.get(chat.id);
    if (threadId && currentThread?.id === threadId && currentThread.providerInstanceId !== providerInstanceId) {
      forgetProviderThread(chat.id);
      threadId = undefined;
    }
    let fresh = false;
    if (!threadId) {
      const project = await api.agents.project(folder);
      if (!project) throw new Error("The assistant needs a trusted project. Trust this folder to continue.");
      const model = api.storage.get("model", null);
      const thread = await api.agents.create({ projectId: project.id, providerInstanceId, model: model || undefined, instructions: INSTRUCTIONS, permissionMode: permissionMode() });
      threadId = thread.id;
      providerThreads.set(chat.id, threadId);
      fresh = true;
    }
    currentThread = { id: threadId, providerInstanceId };
    subscribe(threadId);
    await ensureProvider(providerInstanceId);
    await attachTools(threadId);
    return { threadId, fresh };
  };

  const showOpenFolder = () => {
    resetBubble();
    addCard(el("div", { className: "arc-assistant-card" }, [
      el("div", { className: "arc-assistant-card-title", text: "Open a folder to chat" }),
      el("div", { className: "arc-assistant-card-detail", text: "The assistant works inside a project, so it needs an open workspace." }),
      el("div", { className: "arc-assistant-actions" }, [
        actionButton("Not now", () => hideBubble(), { variant: "ghost" }),
        actionButton("Open Folder", () => { hideBubble(); void api.app.openWorkspace(); }, { variant: "primary" }),
      ]),
    ]));
  };

  const submit = async (override) => {
    const text = (override ?? input.value).trim();
    if (!text) return;
    if (running) {
      say("Wait for the current answer, or stop it from the command palette.");
      return;
    }
    input.value = "";
    input.style.height = "auto";
    sendButton.classList.add("is-empty");
    const context = attached;
    attached = null;
    input.placeholder = contextPlaceholder(null);
    closeBox();
    if (!workspace()) {
      showOpenFolder();
      return;
    }
    const chat = ensureActiveChat();
    if (renderedChat.id !== chat.id) renderChat();
    const earlier = chat.messages;
    const userMessage = { id: newId("msg"), role: "user", text, at: new Date().toISOString() };
    renderMessage(userMessage);
    recordMessage(chat.id, userMessage);
    resetBubble();
    setBubbleStatus(typing());
    setMood("think");
    try {
      const { threadId, fresh } = await ensureThread(chat);
      const recap = fresh ? chatRecap(earlier) : "";
      const payload = [recap, text, context ? buildContextBlock(context) : ""].filter(Boolean).join("\n\n");
      runChatId = chat.id;
      running = true;
      await api.agents.send(threadId, payload);
    } catch (error) {
      runChatId = null;
      running = false;
      setBubbleStatus(null);
      setMood("error", { revertAfter: 4000 });
      const message = error instanceof Error ? error.message : String(error);
      if (message.startsWith("Open a folder")) showOpenFolder();
      else say(message, "error");
    }
  };

  const stopRun = async () => {
    if (!currentThread) return;
    try { await api.agents.interrupt(currentThread.id); } catch (error) { say(String(error), "error"); }
  };

  // ----- Chat management (Assistant tab only) -----
  const newChat = () => {
    const data = loadChats();
    data.activeId = null;
    saveChats(data);
    ensureActiveChat();
    renderChat();
  };
  const selectChat = (chatId) => {
    const data = loadChats();
    data.activeId = chatId;
    saveChats(data);
    renderChat();
  };
  const deleteChat = (chatId) => {
    forgetProviderThread(chatId);
    const data = loadChats();
    data.chats = data.chats.filter((chat) => chat.id !== chatId);
    if (data.activeId === chatId) data.activeId = data.chats[0]?.id ?? null;
    saveChats(data);
    renderChat();
  };
  const deleteAllChats = () => {
    for (const chat of loadChats().chats) forgetProviderThread(chat.id);
    saveChats({ activeId: null, chats: [] });
    renderChat();
  };

  api.events.on("workspace:changed", () => {
    unsubscribe?.();
    unsubscribe = null;
    currentThread = null;
    renderChat();
    chatListeners.forEach((listener) => listener());
  });

  // ----- Editor context -----
  const captureContext = () => {
    const context = api.editor.getContext() ?? api.editor.getLastActive();
    if (!context) return null;
    const path = toWorkspaceRelative(context.path, workspace());
    if (!path) return null;
    const text = api.editor.getText(path) ?? "";
    const selection = context.selection ?? { from: 0, to: 0 };
    const from = Math.min(selection.from, selection.to);
    const to = Math.max(selection.from, selection.to);
    const selectionText = to > from ? text.slice(from, to) : "";
    return {
      path,
      language: context.language,
      version: context.version,
      cursorLine: context.cursor?.line ?? lineOfOffset(text, from),
      selectionText: selectionText.length > 20_000 ? `${selectionText.slice(0, 20_000)}\n…` : selectionText,
      startLine: lineOfOffset(text, from),
      endLine: lineOfOffset(text, Math.max(from, to - 1)),
    };
  };

  // ----- Provider approvals and questions -----
  const cards = new Map();
  const removeCard = (id) => {
    const card = cards.get(id);
    cards.delete(id);
    if (card) dropCard(card);
  };

  const renderProviderApproval = (approval) => {
    if (approval.decision || approval.resolvedAt) { removeCard(approval.id); return; }
    if (cards.has(approval.id)) return;
    if (config().autoMode) {
      void api.agents.respondApproval(approval.id, "once").catch((error) => say(String(error), "error"));
      return;
    }
    const respond = (decision) => {
      removeCard(approval.id);
      void api.agents.respondApproval(approval.id, decision).catch((error) => say(String(error), "error"));
    };
    const card = el("div", { className: "arc-assistant-card", role: "group", "aria-label": approval.title }, [
      el("div", { className: "arc-assistant-card-title", text: approval.title || "Permission needed" }),
      approval.detail ? el("div", { className: "arc-assistant-card-detail", text: approval.detail }) : null,
      el("div", { className: "arc-assistant-actions" }, [
        actionButton("Reject", () => respond("reject"), { variant: "ghost" }),
        actionButton("Always", () => respond("always")),
        actionButton("Allow once", () => respond("once"), { variant: "primary" }),
      ]),
    ]);
    cards.set(approval.id, card);
    addCard(card);
  };

  const renderProviderQuestion = (question) => {
    if (question.status !== "pending") { removeCard(question.id); return; }
    if (cards.has(question.id)) return;
    const fields = question.questions.map((prompt) => {
      if (prompt.options?.length && prompt.multiple) {
        const checks = prompt.options.map((option) => {
          const check = el("input", { type: "checkbox", value: option.value ?? option.label });
          return { check, node: el("label", { className: "arc-assistant-check" }, [check, document.createTextNode(option.label)]) };
        });
        return { prompt, node: el("div", {}, checks.map((entry) => entry.node)), read: () => checks.filter((entry) => entry.check.checked).map((entry) => entry.check.value) };
      }
      if (prompt.options?.length) {
        const holder = el("div", { className: "arc-assistant-control" });
        let value = prompt.options[0].value ?? prompt.options[0].label;
        const control = api.ui.controls.select(holder, {
          value,
          ariaLabel: prompt.question,
          options: prompt.options.map((option) => ({ value: option.value ?? option.label, label: option.label })),
          onChange: (next) => { value = next; control.update({ value: next }); },
        });
        return { prompt, node: holder, read: () => value, dispose: control.dispose };
      }
      if (prompt.kind === "boolean") {
        const check = el("input", { type: "checkbox", "aria-label": prompt.question });
        return { prompt, node: el("label", { className: "arc-assistant-check" }, [check, document.createTextNode("Yes")]), read: () => check.checked };
      }
      const field = el("input", { className: "arc-assistant-field-input", type: prompt.secret ? "password" : prompt.kind === "number" ? "number" : "text", "aria-label": prompt.question });
      return { prompt, node: field, read: () => (prompt.kind === "number" ? Number(field.value) : field.value) };
    });
    const finish = () => {
      for (const field of fields) field.dispose?.();
      removeCard(question.id);
    };
    const card = el("div", { className: "arc-assistant-card", role: "group", "aria-label": "Question" }, [
      ...fields.flatMap(({ prompt, node }) => [el("div", { className: "arc-assistant-card-title", text: prompt.header || prompt.question }), prompt.header ? el("div", { className: "arc-assistant-card-detail", text: prompt.question }) : null, node]),
      el("div", { className: "arc-assistant-actions" }, [
        actionButton("Skip", () => { finish(); void api.agents.rejectQuestion(question.id).catch(() => undefined); }, { variant: "ghost" }),
        actionButton("Answer", () => {
          const answers = {};
          for (const { prompt, read } of fields) {
            const value = read();
            if (value !== "" && !(Array.isArray(value) && !value.length)) answers[prompt.id] = value;
          }
          finish();
          void api.agents.respondQuestion(question.id, answers).catch((error) => say(String(error), "error"));
        }, { variant: "primary" }),
      ]),
    ]);
    cards.set(question.id, card);
    addCard(card);
  };

  // ----- Arc tool approvals -----
  const askApproval = ({ title, detail, confirmLabel = "Allow", diff }) => new Promise((resolve) => {
    showBubble();
    const finish = (allowed) => {
      dropCard(card);
      resolve(allowed);
    };
    const card = el("div", { className: "arc-assistant-card", role: "group", "aria-label": title }, [
      el("div", { className: "arc-assistant-card-title", text: title }),
      detail ? el("div", { className: "arc-assistant-card-detail", text: detail }) : null,
      diff ? el("div", { className: "arc-assistant-diff", role: "region", "aria-label": "Proposed change" }, diff.map((row) => el("div", {
        className: row.kind === "add" ? "is-add" : row.kind === "remove" ? "is-remove" : undefined,
        text: `${row.kind === "add" ? "+" : row.kind === "remove" ? "-" : " "} ${row.text}`,
      }))) : null,
      el("div", { className: "arc-assistant-actions" }, [
        actionButton(diff ? "Cancel" : "Deny", () => finish(false), { variant: "ghost" }),
        actionButton(confirmLabel, () => finish(true), { variant: "primary" }),
      ]),
    ]);
    addCard(card);
    card.querySelector(".action-button--primary")?.focus();
  });

  const askUser = (question, options) => new Promise((resolve) => {
    showBubble();
    const answer = el("input", { className: "arc-assistant-field-input", type: "text", "aria-label": question });
    const done = (value) => { dropCard(card); resolve(value ? `The user answered: ${value}` : "The user did not answer."); };
    answer.addEventListener("keydown", (event) => { if (event.key === "Enter") { event.preventDefault(); done(answer.value.trim()); } });
    const card = el("div", { className: "arc-assistant-card", role: "group", "aria-label": "Question" }, [
      el("div", { className: "arc-assistant-card-title", text: question }),
      options.length ? el("div", { className: "arc-assistant-actions" }, options.map((option) => actionButton(option, () => done(option)))) : null,
      answer,
      el("div", { className: "arc-assistant-actions" }, [actionButton("Skip", () => done(""), { variant: "ghost" }), actionButton("Answer", () => done(answer.value.trim()), { variant: "primary" })]),
    ]);
    addCard(card);
    (options.length ? card.querySelector("button") : answer)?.focus();
  });

  const audit = (name, target, outcome) => {
    const state = outcome === "done" ? "success" : outcome === "denied" || outcome === "failed" ? "failed" : "running";
    addBubbleNode(el("div", { className: `arc-assistant-row is-${state}` }, [
      el("span", { className: "arc-assistant-dot" }),
      el("span", { text: `${name.replace(/^arc_/, "").replaceAll("_", " ")}${target ? ` · ${target}` : ""} · ${outcome}` }),
    ]));
  };

  const tool = (definition, capability, run, describe) => {
    api.mcp.exposeTool(definition, async (args = {}) => {
      const summary = describe ? describe(args) : null;
      try {
        const decision = permissionDecision(capability, config());
        if (decision === "deny") {
          if (capability !== "read") audit(definition.name, summary?.target, "denied");
          return toolError(`${CAPABILITY_LABELS[capability]} is turned off for the assistant.`);
        }
        if (decision === "ask" && summary) {
          const allowed = await askApproval(summary);
          if (!allowed) {
            audit(definition.name, summary.target, "denied");
            return toolError("The user denied this action. Do not retry it.");
          }
        }
        const result = await run(args);
        if (capability !== "read") audit(definition.name, summary?.target, "done");
        return toolText(result ?? "Done.");
      } catch (error) {
        if (capability !== "read") audit(definition.name, summary?.target, "failed");
        return toolError(error instanceof Error ? error.message : String(error));
      }
    });
  };

  const waitForEditor = async (path) => {
    for (let attempt = 0; attempt < 40; attempt += 1) {
      const context = api.editor.getContext(path);
      if (context) return context;
      await delay(api, 75);
    }
    return null;
  };

  const pathArg = { type: "string", description: "Path relative to the workspace root." };

  // Read tools
  tool({ name: "arc_context", description: "Active file, language, cursor line, selected text with line numbers, and visible lines.", inputSchema: objectSchema({}) }, "read", () => {
    const context = captureContext();
    if (!context) return "No file is open in the editor.";
    const text = api.editor.getText(context.path) ?? "";
    const visible = (api.editor.getVisibleRanges(context.path) || []).map((range) => `${lineOfOffset(text, range.from)}-${lineOfOffset(text, range.to)}`);
    return { ...context, visibleLines: visible, openFiles: api.app.getState().openFiles.map((file) => file.path) };
  });
  tool({ name: "arc_read_file", description: "Read a workspace text file. Returns at most 200 KB.", inputSchema: objectSchema({ path: pathArg }, ["path"]) }, "read", async ({ path }) => {
    const text = await api.files.read(resolveWorkspacePath(path));
    return text.length > 200_000 ? `${text.slice(0, 200_000)}\n… (truncated)` : text;
  });
  tool({ name: "arc_list_files", description: "List files in a workspace folder.", inputSchema: objectSchema({ path: { ...pathArg, description: "Folder relative to the workspace root. Empty for the root." }, recursive: { type: "boolean" } }) }, "read", async ({ path = "", recursive = false }) => {
    const folder = resolveWorkspacePath(path);
    const entries = recursive
      ? await api.files.listRecursive(folder, { exclude: ["node_modules", ".git", "dist", "target"], maxResults: 500 })
      : await api.files.list(folder);
    return entries.map((entry) => `${entry.kind === "directory" ? "dir " : "file"} ${toWorkspaceRelative(entry.path, workspace()) ?? entry.path}`).join("\n");
  });
  tool({ name: "arc_search_text", description: "Search workspace text. Returns path, line, and a preview for each match.", inputSchema: objectSchema({ query: { type: "string" }, include: { type: "string", description: "Optional glob such as src/**/*.ts" } }, ["query"]) }, "read", async ({ query, include }) => {
    const matches = await api.files.searchText(String(query), { include, maxResults: 200, exclude: ["node_modules", ".git", "dist", "target"] });
    return matches.map((match) => `${toWorkspaceRelative(match.path, workspace()) ?? match.path}:${match.line}: ${match.preview.trim()}`).join("\n") || "No matches.";
  });
  tool({ name: "arc_stat", description: "File or folder metadata.", inputSchema: objectSchema({ path: pathArg }, ["path"]) }, "read", ({ path }) => api.files.stat(resolveWorkspacePath(path)));
  tool({ name: "arc_git_status", description: "Git status of the workspace.", inputSchema: objectSchema({}) }, "read", () => api.git.getStatus());
  tool({ name: "arc_git_diff", description: "Git diff for the workspace or one file.", inputSchema: objectSchema({ path: pathArg, staged: { type: "boolean" } }) }, "read", ({ path, staged }) => api.git.getDiff(undefined, path ? resolveWorkspacePath(path) : undefined, { staged: Boolean(staged) }));
  tool({ name: "arc_list_themes", description: "Installed editor color themes and app themes, with the current ones.", inputSchema: objectSchema({}) }, "read", () => {
    const settings = api.settings.get();
    const appThemes = api.settings.describe().find((entry) => entry.id === "appTheme")?.options ?? [];
    return { current: settings.selectedTheme, themes: api.themes.list(), currentAppTheme: settings.appTheme, appThemes };
  });
  tool({ name: "arc_app_state", description: "Arc in one call: workspace, active file, open files with unsaved flags, which views are open, terminals, and the current themes.", inputSchema: objectSchema({}) }, "read", () => {
    const state = api.app.getState();
    return {
      workspace: state.workspace || null,
      activeFile: state.activeFile || null,
      openFiles: state.openFiles,
      views: api.app.views(),
      terminals: state.terminals,
      theme: state.settings.selectedTheme,
      appTheme: state.settings.appTheme,
    };
  });
  tool({ name: "arc_get_settings", description: "Arc settings with label, section, description, current value, and choices for themes. Pass query to filter, for example \"font\" or \"terminal\".", inputSchema: objectSchema({ query: { type: "string" } }) }, "read", ({ query }) => visibleSettings(api.settings.describe(), query));
  tool({ name: "arc_list_commands", description: "Every command palette command, built-in (ids start with arc:) and from plugins. Pass query to filter by title.", inputSchema: objectSchema({ query: { type: "string" } }) }, "read", ({ query }) => {
    const needle = typeof query === "string" ? query.trim().toLowerCase() : "";
    return api.commands.list()
      .filter((command) => !command.id.startsWith(`${SELF_ID}:`))
      .filter((command) => !needle || `${command.title} ${command.description ?? ""} ${command.pluginName}`.toLowerCase().includes(needle))
      .map(({ id, title, description, pluginName }) => ({ id, title, description, source: pluginName }));
  });
  tool({ name: "arc_list_plugins", description: "Installed plugins with id, name, version, and whether each is enabled.", inputSchema: objectSchema({}) }, "read", () => api.plugins.list().map(({ id, name, version, description, enabled, builtin }) => ({ id, name, version, description, enabled, builtin })));
  tool({ name: "arc_list_agent_projects", description: "Projects in the Agents tab.", inputSchema: objectSchema({}) }, "read", async () => (await api.agents.projects()).map(({ id, name, path, trusted }) => ({ id, name, path, trusted })));
  tool({ name: "arc_list_terminals", description: "Open Arc terminals with id, title, and folder.", inputSchema: objectSchema({}) }, "read", () => api.terminal.list());
  tool({ name: "arc_list_agents", description: "Agents providers set up in Arc.", inputSchema: objectSchema({}) }, "read", async () => (await api.agents.providers()).map(({ id, label, driver, kind }) => ({ id, label, driver, kind })));
  tool({ name: "arc_list_agent_threads", description: "Chats in the Agents tab for the open project.", inputSchema: objectSchema({}) }, "read", async () => {
    const project = workspace() ? await api.agents.project(workspace()) : null;
    if (!project) return "No trusted project is open.";
    return (await api.agents.threads(project.id)).map(({ id, title, providerInstanceId, uiStatus, updatedAt }) => ({ id, title, providerInstanceId, uiStatus, updatedAt }));
  });
  tool({
    name: "arc_ask_user",
    description: "Ask the user a short question and wait for the answer. Use when the request is ambiguous.",
    inputSchema: objectSchema({ question: { type: "string" }, options: { type: "array", items: { type: "string" } } }, ["question"]),
  }, "read", ({ question, options }) => askUser(String(question), Array.isArray(options) ? options.map(String).slice(0, 8) : []));

  // Act tools
  tool({ name: "arc_open_file", description: "Open a workspace file in the editor.", inputSchema: objectSchema({ path: pathArg }, ["path"]) }, "read", async ({ path }) => {
    await api.editor.open(resolveWorkspacePath(path));
    return `Opened ${path}.`;
  });
  tool({ name: "arc_open_at", description: "Open a file at a line and column.", inputSchema: objectSchema({ path: pathArg, line: { type: "integer", minimum: 1 }, column: { type: "integer", minimum: 1 } }, ["path", "line"]) }, "read", async ({ path, line, column }) => {
    await api.editor.openAt(resolveWorkspacePath(path), Number(line), column ? Number(column) : undefined);
    return `Opened ${path}:${line}.`;
  });
  tool({ name: "arc_reveal_range", description: "Scroll an open file to show lines startLine..endLine.", inputSchema: objectSchema({ path: pathArg, startLine: { type: "integer", minimum: 1 }, endLine: { type: "integer", minimum: 1 } }, ["path", "startLine"]) }, "read", async ({ path, startLine, endLine }) => {
    const relative = resolveWorkspacePath(path);
    await api.editor.open(relative);
    const text = api.editor.getText(relative) ?? "";
    api.editor.revealRange(lineRange(text, Number(startLine), Number(endLine ?? startLine)), relative);
    return `Revealed ${path}:${startLine}.`;
  });
  api.mcp.exposeTool({
    name: "arc_apply_edit",
    description: "Propose an edit. Replaces lines startLine..endLine (1-based, inclusive) with text, or the whole file when no lines are given. The user sees a diff and applies or cancels it. The edit lands in the editor unsaved.",
    inputSchema: objectSchema({ path: pathArg, startLine: { type: "integer", minimum: 1 }, endLine: { type: "integer", minimum: 1 }, text: { type: "string" } }, ["path", "text"]),
  }, async ({ path, startLine, endLine, text }) => {
    let relative;
    try {
      relative = resolveWorkspacePath(path);
      await api.editor.open(relative);
      const opened = await waitForEditor(relative);
      if (!opened) throw new Error(`Could not open ${relative} in the editor.`);
      const current = api.editor.getText(relative) ?? "";
      const range = startLine ? lineRange(current, Number(startLine), Number(endLine ?? startLine)) : { from: 0, to: current.length };
      const before = current.slice(range.from, range.to);
      const replacement = String(text ?? "");
      if (before === replacement) return toolText("No change: the text is already the same.");
      const target = startLine ? `${relative}:${startLine}-${endLine ?? startLine}` : relative;
      const allowed = config().autoMode || await askApproval({ title: `Edit ${target}`, diff: diffLines(before, replacement), confirmLabel: "Apply" });
      if (!allowed) {
        audit("arc_apply_edit", target, "denied");
        return toolError("The user cancelled this edit. Do not retry it unless they ask.");
      }
      api.editor.applyEdits([{ range, text: replacement }], relative, opened.version);
      audit("arc_apply_edit", target, "done");
      return toolText(`Applied the edit to ${target}. The file is unsaved until the user saves it.`);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      audit("arc_apply_edit", relative, "failed");
      return toolError(message.includes("expectedVersion") ? "The file changed after the edit was proposed. Read it again and propose a new edit." : message);
    }
  });
  tool({ name: "arc_create_file", description: "Create a workspace file with optional content.", inputSchema: objectSchema({ path: pathArg, content: { type: "string" } }, ["path"]) }, "edit", async ({ path, content }) => {
    const relative = resolveWorkspacePath(path);
    if (await api.files.exists(relative)) throw new Error(`${relative} already exists.`);
    await api.files.create(relative, String(content ?? ""));
    await api.files.refresh();
    return `Created ${relative}.`;
  }, ({ path, content }) => ({ title: `Create ${path}`, target: path, detail: content ? String(content).slice(0, 600) : "Empty file", confirmLabel: "Create" }));
  tool({ name: "arc_create_directory", description: "Create a workspace folder.", inputSchema: objectSchema({ path: pathArg }, ["path"]) }, "edit", async ({ path }) => {
    const relative = resolveWorkspacePath(path);
    await api.files.createDirectory(relative);
    await api.files.refresh();
    return `Created folder ${relative}.`;
  }, ({ path }) => ({ title: `Create folder ${path}`, target: path, confirmLabel: "Create" }));
  tool({ name: "arc_rename_file", description: "Rename or move a workspace file or folder.", inputSchema: objectSchema({ path: pathArg, newPath: pathArg }, ["path", "newPath"]) }, "edit", async ({ path, newPath }) => {
    const from = resolveWorkspacePath(path);
    const to = resolveWorkspacePath(newPath);
    if (!from || !to) throw new Error("Both paths are required.");
    await api.files.move(from, to);
    await api.files.refresh();
    return `Renamed ${from} to ${to}.`;
  }, ({ path, newPath }) => ({ title: "Rename", target: path, detail: `${path} → ${newPath}`, confirmLabel: "Rename" }));
  tool({ name: "arc_delete_file", description: "Move a workspace file or folder to the trash.", inputSchema: objectSchema({ path: pathArg }, ["path"]) }, "edit", async ({ path }) => {
    const relative = resolveWorkspacePath(path);
    if (!relative) throw new Error("The workspace root cannot be deleted.");
    await api.files.trash(relative);
    await api.files.refresh();
    return `Moved ${relative} to the trash.`;
  }, ({ path }) => ({ title: `Delete ${path}`, target: path, detail: "The item moves to the trash.", confirmLabel: "Delete" }));
  tool({ name: "arc_set_theme", description: "Change the editor color theme (id) and/or the app theme (appTheme). Ids come from arc_list_themes. Plays the theme switch animation when it is on.", inputSchema: objectSchema({ id: { type: "string" }, appTheme: { type: "string" } }) }, "arc", ({ id, appTheme }) => {
    if (!id && !appTheme) throw new Error("Give id, appTheme, or both.");
    const patch = {};
    if (id) {
      if (!api.themes.list().some((theme) => theme.id === id)) throw new Error(`Unknown theme: ${id}.`);
      patch.selectedTheme = String(id);
    }
    if (appTheme) {
      const options = api.settings.describe().find((entry) => entry.id === "appTheme")?.options ?? [];
      if (!options.some((theme) => theme.id === appTheme)) throw new Error(`Unknown app theme: ${appTheme}.`);
      patch.appTheme = String(appTheme);
    }
    api.settings.update(patch);
    return `Theme set to ${[id, appTheme].filter(Boolean).join(" and ")}.`;
  }, ({ id, appTheme }) => ({ title: "Change theme", target: [id, appTheme].filter(Boolean).join(", "), detail: [id && `Editor theme: ${id}`, appTheme && `App theme: ${appTheme}`].filter(Boolean).join("\n"), confirmLabel: "Change" }));
  tool({ name: "arc_update_settings", description: "Change Arc settings with a partial settings object. Agents, remote, plugin, speech, and security settings are refused.", inputSchema: objectSchema({ patch: { type: "object" } }, ["patch"]) }, "arc", ({ patch }) => {
    const current = api.settings.get();
    const safe = safeSettingsPatch(patch);
    const unknown = Object.keys(safe).filter((key) => !(key in current));
    if (unknown.length) throw new Error(`Unknown settings: ${unknown.join(", ")}.`);
    api.settings.update(safe);
    return `Updated ${Object.keys(safe).join(", ")}.`;
  }, ({ patch }) => ({ title: "Change settings", target: Object.keys(patch || {}).join(", "), detail: JSON.stringify(patch, null, 2), confirmLabel: "Change" }));
  tool({ name: "arc_panel", description: "Open, close, or toggle an Arc view. explorer is the file tree, preview the web preview, builder the plugin and theme creator, remote is Remote Development, assistant your own settings. terminal and assistant can only be opened.", inputSchema: objectSchema({ panel: { type: "string", enum: VIEW_NAMES }, action: { type: "string", enum: ["open", "close", "toggle"] } }, ["panel"]) }, "read", async ({ panel, action }) => {
    const request = panelRequest(panel, action ?? "open");
    if (request.panel === "terminal") {
      if (!api.terminal.open()) throw new Error("Could not open a terminal.");
      return "Opened a terminal.";
    }
    if (request.panel === "assistant") {
      api.app.openPanel("assistant");
      return "Opened the assistant settings.";
    }
    api.app.setView(request.panel, request.action === "toggle" ? undefined : request.action === "open");
    await delay(api, 50);
    return `${request.panel} is ${api.app.views()[request.panel] ? "open" : "closed"}.`;
  });
  tool({ name: "arc_open_preview", description: "Open the web preview, optionally at a loopback URL.", inputSchema: objectSchema({ url: { type: "string" } }) }, "arc", ({ url }) => {
    if (url && !/^https?:\/\/(127\.0\.0\.1|localhost)(:\d+)?(\/|$)/.test(String(url))) throw new Error("Only localhost preview URLs are allowed.");
    api.openPreview(url ? String(url) : undefined);
    return "Opened the preview.";
  }, ({ url }) => ({ title: "Open preview", target: url || "preview", confirmLabel: "Open" }));
  tool({ name: "arc_notify", description: "Show a short notification in Arc.", inputSchema: objectSchema({ message: { type: "string" } }, ["message"]) }, "arc", ({ message }) => {
    api.ui.notify(String(message).slice(0, 300));
    return "Shown.";
  }, ({ message }) => ({ title: "Show notification", target: "notification", detail: String(message).slice(0, 300), confirmLabel: "Show" }));
  tool({ name: "arc_run_terminal", description: "Run a shell command in a new Arc terminal. The output is not returned; ask the user if you need it.", inputSchema: objectSchema({ command: { type: "string" }, cwd: { ...pathArg, description: "Working folder relative to the workspace root." } }, ["command"]) }, "terminal", ({ command, cwd }) => {
    const folder = resolveWorkspacePath(cwd ?? "");
    const line = folder ? `cd ${shellQuote(folder)} && ${command}` : String(command);
    const id = api.terminal.open(line);
    if (!id) throw new Error("Could not open a terminal.");
    return `Started in terminal ${id}.`;
  }, ({ command, cwd }) => ({
    title: "Run in terminal",
    target: String(command).slice(0, 60),
    detail: `Command: ${command}\nFolder: ${(() => { try { return `${workspace()}/${resolveWorkspacePath(cwd ?? "")}`.replace(/\/$/, ""); } catch { return "invalid"; } })()}`,
    confirmLabel: "Run",
  }));
  tool({ name: "arc_start_chat", description: "Start a new chat in the Agents tab for the open project and send it a first message.", inputSchema: objectSchema({ prompt: { type: "string" }, providerInstanceId: { type: "string" } }, ["prompt"]) }, "agents", async ({ prompt, providerInstanceId }) => {
    const project = await api.agents.project(workspace());
    if (!project) throw new Error("No trusted project is open.");
    const provider = providerInstanceId ? String(providerInstanceId) : await chosenProvider();
    const thread = await api.agents.create({ projectId: project.id, providerInstanceId: provider, owned: false });
    await ensureProvider(provider);
    await api.agents.send(thread.id, String(prompt));
    return { threadId: thread.id, message: "Started the chat. It appears in the Agents tab." };
  }, ({ prompt }) => ({ title: "Start an Agents chat", target: "Agents", detail: String(prompt).slice(0, 600), confirmLabel: "Start" }));
  tool({ name: "arc_send_chat", description: "Send a message to an existing Agents chat by id.", inputSchema: objectSchema({ threadId: { type: "string" }, text: { type: "string" } }, ["threadId", "text"]) }, "agents", async ({ threadId: target, text }) => {
    const detail = await api.agents.open(String(target));
    if (detail.thread.owner) throw new Error("That chat belongs to the assistant itself.");
    await ensureProvider(detail.thread.providerInstanceId);
    await api.agents.send(detail.thread.id, String(text));
    return `Sent to ${detail.thread.title}.`;
  }, ({ threadId: target, text }) => ({ title: "Send to an Agents chat", target, detail: String(text).slice(0, 600), confirmLabel: "Send" }));
  tool({ name: "arc_open_agents", description: "Open the Agents tab, optionally on a chat.", inputSchema: objectSchema({ threadId: { type: "string" } }) }, "agents", async ({ threadId: target }) => {
    await api.app.openAgents(target ? String(target) : undefined);
    return "Opened Agents.";
  }, ({ threadId: target }) => ({ title: "Open Agents", target: target || "Agents", confirmLabel: "Open" }));
  tool({ name: "arc_close_file", description: "Close a file tab, or the active tab when path is empty. Refuses files with unsaved changes; save them first.", inputSchema: objectSchema({ path: pathArg }) }, "read", async ({ path }) => {
    const relative = path ? resolveWorkspacePath(path) : undefined;
    const state = api.app.getState();
    const target = relative ?? state.activeFile;
    if (!target) return "No tab is active.";
    if (state.openFiles.some((file) => file.dirty && (file.path === target || toWorkspaceRelative(file.path, workspace()) === target))) {
      throw new Error(`${target} has unsaved changes. Save it with arc_save_file or ask the user.`);
    }
    if (!(await api.editor.close(relative))) throw new Error(`${target} is not open.`);
    return `Closed ${target}.`;
  });
  tool({ name: "arc_save_file", description: "Save one open file, the active file when path is empty, or every unsaved file with all: true.", inputSchema: objectSchema({ path: pathArg, all: { type: "boolean" } }) }, "edit", async ({ path, all }) => {
    if (all) return `Saved ${await api.editor.saveAll()} file(s).`;
    const relative = path ? resolveWorkspacePath(path) : undefined;
    if (!(await api.editor.save(relative))) throw new Error(`${relative ?? "The active file"} was not saved.`);
    return `Saved ${relative ?? "the active file"}.`;
  }, ({ path, all }) => ({ title: all ? "Save all files" : "Save file", target: all ? "all unsaved files" : path || "active file", confirmLabel: "Save" }));
  tool({ name: "arc_format_file", description: "Format an open file, or the active file when path is empty.", inputSchema: objectSchema({ path: pathArg }) }, "edit", async ({ path }) => {
    const relative = path ? resolveWorkspacePath(path) : undefined;
    if (relative) await api.editor.open(relative);
    await api.editor.format(relative);
    return `Formatted ${relative ?? "the active file"}.`;
  }, ({ path }) => ({ title: "Format file", target: path || "active file", confirmLabel: "Format" }));
  tool({ name: "arc_split_editor", description: "Split the editor to the right or down. Open a file afterwards to fill the new pane.", inputSchema: objectSchema({ direction: { type: "string", enum: ["right", "down"] } }) }, "read", ({ direction }) => {
    api.editor.split(direction === "down" ? "down" : "right");
    return `Split the editor ${direction === "down" ? "down" : "right"}.`;
  });
  tool({ name: "arc_run_command", description: "Run a command palette command by id from arc_list_commands.", inputSchema: objectSchema({ id: { type: "string" } }, ["id"]) }, "arc", async ({ id }) => {
    const command = api.commands.list().find((entry) => entry.id === id);
    if (!command) throw new Error(`Unknown command: ${id}. Call arc_list_commands.`);
    if (command.id.startsWith(`${SELF_ID}:`)) throw new Error("Assistant commands cannot be run from a tool.");
    await api.commands.execute(command.id);
    return `Ran ${command.title}.`;
  }, ({ id }) => ({ title: "Run command", target: api.commands.list().find((entry) => entry.id === id)?.title ?? String(id), confirmLabel: "Run" }));
  tool({ name: "arc_set_plugin_enabled", description: "Enable or disable an installed plugin by id from arc_list_plugins.", inputSchema: objectSchema({ id: { type: "string" }, enabled: { type: "boolean" } }, ["id", "enabled"]) }, "arc", async ({ id, enabled }) => {
    if (id === SELF_ID) throw new Error("The assistant cannot turn itself off. The user can do it in the Plugins tab.");
    const plugin = api.plugins.get(String(id));
    if (!plugin) throw new Error(`Unknown plugin: ${id}.`);
    await api.plugins.setEnabled(plugin.id, Boolean(enabled));
    return `${plugin.name} is ${enabled ? "enabled" : "disabled"}.`;
  }, ({ id, enabled }) => ({ title: `${enabled ? "Enable" : "Disable"} plugin`, target: api.plugins.get(String(id))?.name ?? String(id), confirmLabel: enabled ? "Enable" : "Disable" }));
  tool({ name: "arc_open_workspace", description: "Open a folder as the Arc workspace by absolute path, or show the folder picker when path is empty. Your chat context follows the new workspace.", inputSchema: objectSchema({ path: { type: "string", description: "Absolute folder path." } }) }, "arc", async ({ path }) => {
    await api.app.openWorkspace(path ? String(path) : undefined);
    return path ? `Opened ${path}.` : "Showed the folder picker.";
  }, ({ path }) => ({ title: "Open workspace", target: path || "folder picker", confirmLabel: "Open" }));
  const agentsProjectFor = async (path) => {
    const folder = path ? String(path) : workspace();
    if (!folder) throw new Error("No folder is open. Pass path.");
    const project = await api.agents.project(folder);
    if (!project) throw new Error("The project was not trusted.");
    return project;
  };
  tool({ name: "arc_agents_new_chat", description: "Open the Agents tab on a new chat. With prompt, the text goes in the composer; send: true sends it. projectPath picks another project folder (absolute); default is the open workspace.", inputSchema: objectSchema({ prompt: { type: "string" }, send: { type: "boolean" }, providerInstanceId: { type: "string" }, projectPath: { type: "string" } }) }, "agents", async ({ prompt, send, providerInstanceId, projectPath }) => {
    const project = await agentsProjectFor(projectPath);
    const threadId = await api.app.openAgents({ projectId: project.id, newChat: true, prompt: prompt ? String(prompt) : undefined, send: Boolean(send && prompt), providerId: providerInstanceId ? String(providerInstanceId) : undefined });
    return { threadId, message: `Started a new chat in ${project.name}${send && prompt ? " and sent the prompt" : ""}.` };
  }, ({ prompt, projectPath }) => ({ title: "New Agents chat", target: projectPath || "this project", detail: prompt ? String(prompt).slice(0, 600) : undefined, confirmLabel: "Start" }));
  tool({ name: "arc_agents_add_project", description: "Add a folder to the Agents tab as a project and switch to it. Absolute path, or the folder picker when empty.", inputSchema: objectSchema({ path: { type: "string" } }) }, "agents", async ({ path }) => {
    const folder = path ? String(path) : await api.dialogs.openFolder();
    if (!folder) return "No folder was picked.";
    const project = await agentsProjectFor(folder);
    await api.app.openAgents({ projectId: project.id });
    return { projectId: project.id, message: `Added ${project.name} to Agents.` };
  }, ({ path }) => ({ title: "Add Agents project", target: path || "folder picker", confirmLabel: "Add" }));
  tool({ name: "arc_agents_open_project", description: "Show a project in the Agents tab by id from arc_list_agent_projects.", inputSchema: objectSchema({ projectId: { type: "string" } }, ["projectId"]) }, "agents", async ({ projectId }) => {
    const project = (await api.agents.projects()).find((entry) => entry.id === projectId);
    if (!project) throw new Error(`Unknown project: ${projectId}.`);
    await api.app.openAgents({ projectId: project.id });
    return `Showing ${project.name} in Agents.`;
  }, ({ projectId }) => ({ title: "Open Agents project", target: String(projectId), confirmLabel: "Open" }));
  tool({ name: "arc_terminal_send", description: "Type text into an open terminal by id from arc_list_terminals. enter (default true) presses Enter after it.", inputSchema: objectSchema({ id: { type: "string" }, text: { type: "string" }, enter: { type: "boolean" } }, ["id", "text"]) }, "terminal", async ({ id, text, enter }) => {
    if (!api.terminal.list().some((terminal) => terminal.id === id)) throw new Error(`Unknown terminal: ${id}.`);
    await api.terminal.write(String(id), `${text}${enter === false ? "" : "\r"}`);
    return `Sent to terminal ${id}.`;
  }, ({ id, text }) => ({ title: "Type in terminal", target: String(text).slice(0, 60), detail: `Terminal: ${api.terminal.list().find((terminal) => terminal.id === id)?.title ?? id}\nText: ${text}`, confirmLabel: "Send" }));
  tool({ name: "arc_terminal_close", description: "Close an open terminal by id. Its running process stops.", inputSchema: objectSchema({ id: { type: "string" } }, ["id"]) }, "terminal", async ({ id }) => {
    if (!api.terminal.list().some((terminal) => terminal.id === id)) throw new Error(`Unknown terminal: ${id}.`);
    await api.terminal.close(String(id));
    return `Closed terminal ${id}.`;
  }, ({ id }) => ({ title: "Close terminal", target: api.terminal.list().find((terminal) => terminal.id === id)?.title ?? String(id), detail: "Its running process stops.", confirmLabel: "Close" }));
  tool({ name: "arc_window", description: "Control the Arc window: minimize, maximize (toggles), fullscreen, exit_fullscreen, or center. Use arc_update_settings with zoomLevel to zoom.", inputSchema: objectSchema({ action: { type: "string", enum: WINDOW_ACTIONS } }, ["action"]) }, "read", async ({ action }) => {
    if (action === "minimize") await api.window.minimize();
    else if (action === "maximize") await api.window.toggleMaximize();
    else if (action === "fullscreen") await api.window.setFullscreen(true);
    else if (action === "exit_fullscreen") await api.window.setFullscreen(false);
    else if (action === "center") await api.window.center();
    else throw new Error(`Unknown window action: ${action}.`);
    return `Window: ${action}.`;
  });

  // ----- Push-to-talk speech -----
  let speechSession = null;
  let speechStarting = false;
  let talkHeld = false;
  let speechDraft = "";
  const failTalk = (message) => {
    setMood("error", { revertAfter: 3000 });
    resetBubble();
    say(message, "error");
  };
  let voiceTarget = 0;
  let voiceLevel = 0;
  let voiceFrame = 0;
  const animateVoice = () => {
    if (voiceFrame) return;
    const step = () => {
      voiceLevel += (voiceTarget - voiceLevel) * (voiceTarget > voiceLevel ? 0.5 : 0.18);
      robot.style.setProperty("--arc-voice", voiceLevel.toFixed(3));
      const settled = Math.abs(voiceTarget - voiceLevel) < 0.005;
      voiceFrame = settled ? 0 : requestAnimationFrame(step);
    };
    voiceFrame = requestAnimationFrame(step);
  };
  const setVoice = (level) => {
    voiceTarget = reducedMotion.matches ? 0 : level;
    animateVoice();
  };
  api.disposables.add(() => { if (voiceFrame) cancelAnimationFrame(voiceFrame); });
  const startTalk = async () => {
    if (speechSession || speechStarting) return;
    talkHeld = true;
    if (permissionDecision("speech", config()) === "deny") {
      talkHeld = false;
      resetBubble();
      say("Speech is off for the assistant. Turn it on in the Assistant tab.");
      return;
    }
    closeBox();
    root.classList.remove("is-hidden");
    setMood("listen");
    speechStarting = true;
    speechDraft = "";
    try {
      speechSession = await api.speech.start({
        onPartial: () => undefined,
        onLevel: (level) => setVoice(level),
        onFinal: (text) => { speechDraft = `${speechDraft} ${text.trim()}`.trim(); },
        onError: (message) => failTalk(message),
        onEnd: () => finishTalk(),
      });
    } catch (error) {
      speechStarting = false;
      applyVisibility();
      failTalk(error instanceof Error ? error.message : String(error));
      return;
    }
    speechStarting = false;
    if (!talkHeld) void speechSession?.stop();
  };
  let releaseTimer = 0;
  const releaseTalk = () => {
    if (releaseTimer) { api.timers.clearTimeout(releaseTimer); releaseTimer = 0; }
    if (!talkHeld) return;
    talkHeld = false;
    talkCode = "";
    void speechSession?.stop();
  };
  // Key auto-repeat can send keyup and keydown pairs while the keys stay down, so a keyup waits briefly.
  const scheduleRelease = () => {
    if (releaseTimer) api.timers.clearTimeout(releaseTimer);
    releaseTimer = api.timers.setTimeout(() => { releaseTimer = 0; releaseTalk(); }, RELEASE_GRACE_MS);
  };
  const finishTalk = () => {
    speechSession = null;
    setVoice(0);
    const text = speechDraft.trim();
    speechDraft = "";
    if (!text) {
      if (mood === "listen") setMood("idle");
      applyVisibility();
      return;
    }
    if (config().confirmSpeech) {
      if (mood === "listen") setMood("idle");
      openBox("robot", { context: captureContext() });
      input.value = input.value ? `${input.value} ${text}` : text;
      input.dispatchEvent(new Event("input"));
      input.focus();
    } else {
      attached = captureContext();
      void submit(text);
    }
  };
  // Hold mode follows the physical key (event.code), because the editor and some layouts
  // (Ctrl+Alt as AltGr) change event.key or drop modifier flags while the keys stay down.
  let talkCode = "";
  let talkKeyRepeat = false;
  const isTalkKey = (event) => Boolean(talkCode) && event.code === talkCode;
  const onKeyUp = (event) => {
    if (!talkHeld || talkMode() !== "hold") return;
    if (isTalkKey(event) || endsHeldShortcut(event, shortcutFor("talk"))) scheduleRelease();
  };
  const onKeyDown = (event) => {
    if (api.keybindings.matches(event, shortcutFor("talk"))) {
      talkKeyRepeat = event.repeat;
      if (!talkHeld) talkCode = event.code;
    }
    if (!talkHeld) return;
    if (isTalkKey(event) || api.keybindings.matches(event, shortcutFor("talk"))) {
      if (releaseTimer) { api.timers.clearTimeout(releaseTimer); releaseTimer = 0; }
      event.preventDefault();
    } else if (["Control", "Alt", "AltGraph", "Shift", "Meta"].includes(event.key) && releaseTimer) {
      api.timers.clearTimeout(releaseTimer);
      releaseTimer = 0;
    }
  };
  // Losing window focus ends hold mode only if focus does not come back (an input-method popup can blur briefly).
  const onBlur = () => {
    if (!talkHeld || talkMode() !== "hold") return;
    api.timers.setTimeout(() => { if (!document.hasFocus()) releaseTalk(); }, BLUR_GRACE_MS);
  };
  window.addEventListener("keyup", onKeyUp, true);
  window.addEventListener("keydown", onKeyDown, true);
  window.addEventListener("blur", onBlur);
  api.disposables.add(() => {
    window.removeEventListener("keyup", onKeyUp, true);
    window.removeEventListener("keydown", onKeyDown, true);
    window.removeEventListener("blur", onBlur);
  });
  const talkCommand = () => {
    if (talkMode() === "toggle") {
      if (talkKeyRepeat) return;
      if (speechSession || speechStarting) releaseTalk();
      else void startTalk();
      return;
    }
    void startTalk();
  };

  bubble.addEventListener("keydown", (event) => {
    if (event.key === "Escape") { event.stopPropagation(); hideBubble(); }
  });

  // ----- Commands and changeable shortcuts -----
  api.ui.registerCommand({
    id: "ask",
    title: "Arc Assistant: Ask",
    description: "Open a chat box at the mouse with the current file and selection.",
    run: () => openBox("pointer", { context: captureContext() }),
  });
  api.ui.registerCommand({
    id: "talk",
    title: "Arc Assistant: Talk",
    description: "Talk to the assistant: hold the shortcut, or press it to start and again to stop.",
    run: () => talkCommand(),
  });
  api.ui.registerCommand({ id: "open-tab", title: "Arc Assistant: Open Assistant tab", run: () => api.app.openPanel("assistant") });
  api.ui.registerCommand({ id: "stop", title: "Arc Assistant: Stop answer", run: () => void stopRun() });
  api.ui.registerCommand({ id: "history", title: "Arc Assistant: Show chat", run: () => openBox("robot", { history: true }) });
  api.ui.registerCommand({ id: "recenter", title: "Arc Assistant: Recenter robot", run: () => recenter() });
  api.ui.registerCommand({ id: "toggle-robot", title: "Arc Assistant: Show or hide robot", run: () => api.configuration.update("showRobot", !api.configuration.get("showRobot", true)) });
  const bindings = new Map();
  const bindShortcuts = () => {
    for (const name of Object.keys(DEFAULT_SHORTCUTS)) {
      bindings.get(name)?.();
      bindings.delete(name);
      const shortcut = shortcutFor(name);
      if (shortcut) bindings.set(name, api.keybindings.register(name, shortcut));
    }
  };
  bindShortcuts();

  api.configuration.onChanged(({ key }) => {
    if (key === "showRobot") applyVisibility();
    if (key.startsWith("robot") || key.startsWith("shortcut.") || key === "talkMode") applyLook();
    if (key.startsWith("shortcut.")) bindShortcuts();
    if (key === "followSelection" && !api.configuration.get("followSelection", false) && followTarget) {
      followTarget = null;
      glide();
    }
    if (key === "autoMode") {
      for (const threadId of providerThreads.values()) void api.agents.setPermissionMode(threadId, permissionMode()).catch(() => undefined);
    }
    // Controls keep their own state; a re-render would close an open color picker or slider drag.
    if (key !== "robotColor" && key !== "robotSize") settingsListeners.forEach((listener) => listener());
  });

  applyLook();
  applyVisibility();
  placeRobot();
  setMood("idle");
  scheduleBlink();

  // ----- Assistant tab -----
  api.ui.registerPanel({
    id: "assistant",
    title: "Arc Assistant",
    mount: (container) => {
      const chatsCard = el("div", { className: "settings-card" });
      const chatsHead = el("div", { className: "arc-assistant-section-head" });
      const settingsHost = el("div", { className: "arc-assistant-settings" });
      const page = el("div", { className: "arc-assistant-panel arc-plugin-scroll" }, [
        el("header", { className: "arc-assistant-panel-header" }, [
          el("span", { className: "arc-assistant-svg", html: ICONS.robot }),
          el("span", { className: "arc-assistant-panel-title", text: "Arc Assistant" }),
          actionButton("New chat", () => { newChat(); openBox("robot", { history: true }); }, { variant: "primary" }),
        ]),
        el("div", { className: "arc-assistant-panel-body" }, [
          el("section", { className: "settings-section" }, [chatsHead, chatsCard]),
          settingsHost,
        ]),
      ]);
      container.append(page);
      let alive = true;
      let providers = [];
      let models = [];
      let controls = [];

      const row = (label, description, control, { toggle = false } = {}) => el(toggle ? "label" : "div", { className: `settings-row${toggle ? " settings-row--toggle" : ""}` }, [
        el("span", { className: "settings-row-label" }, [
          el("span", { className: "settings-row-title", text: label }),
          description ? el("span", { className: "settings-row-description", text: description }) : null,
        ]),
        el("span", { className: "settings-row-control" }, control),
      ]);
      const section = (title, description, rows) => el("section", { className: "settings-section" }, [
        el("h3", { className: "settings-section-title", text: title }),
        description ? el("p", { className: "settings-section-description", text: description }) : null,
        el("div", { className: "settings-card" }, rows),
      ]);
      const toggle = (key, fallback, label) => {
        const check = el("input", { type: "checkbox", "aria-label": label, checked: api.configuration.get(key, fallback) || undefined });
        check.addEventListener("change", () => api.configuration.update(key, check.checked));
        return check;
      };
      const mountControl = (create) => {
        const holder = el("span", { className: "arc-assistant-control" });
        controls.push(create(holder));
        return holder;
      };
      const select = (label, options, value, onChange) => mountControl((holder) => api.ui.controls.select(holder, { value, options, ariaLabel: label, onChange }));
      const configSelect = (key, fallback, label, options) => select(label, options, api.configuration.get(key, fallback), (value) => api.configuration.update(key, value));
      const shortcut = (name, label) => mountControl((holder) => api.ui.controls.shortcut(holder, {
        value: shortcutFor(name),
        ariaLabel: label,
        onChange: (value) => api.configuration.update(`shortcut.${name}`, value),
      }));

      const renderChats = () => {
        if (!alive) return;
        const data = loadChats();
        const chats = data.chats.toSorted((a, b) => b.updatedAt.localeCompare(a.updatedAt));
        chatsHead.replaceChildren(
          el("h3", { className: "settings-section-title", text: "Chats" }),
          chats.length ? actionButton("Delete all chats", () => {
            if (api.ui.confirm("Delete every assistant chat in this folder? The assistant forgets them.")) deleteAllChats();
          }, { variant: "danger" }) : null,
        );
        chatsCard.replaceChildren(...(chats.length
          ? chats.map((chat) => {
            const node = row(chat.title, `${chat.messages.length} message${chat.messages.length === 1 ? "" : "s"} · ${formatWhen(chat.updatedAt)}`, iconButton(`Delete ${chat.title}`, "trash", (event) => {
              event.stopPropagation();
              deleteChat(chat.id);
            }, { small: true }));
            node.classList.add("arc-assistant-chat-row");
            node.classList.toggle("is-active", chat.id === data.activeId);
            node.tabIndex = 0;
            node.setAttribute("role", "button");
            node.setAttribute("aria-label", `Continue ${chat.title}`);
            const pick = () => { selectChat(chat.id); openBox("robot", { history: true }); };
            node.addEventListener("click", pick);
            node.addEventListener("keydown", (event) => { if (event.target === node && (event.key === "Enter" || event.key === " ")) { event.preventDefault(); pick(); } });
            return node;
          })
          : [el("div", { className: "arc-assistant-empty", text: workspace() ? `No chats yet. Press ${api.keybindings.format(shortcutFor("ask"))} to ask something.` : "Open a folder to keep assistant chats." })]));
      };

      const renderSettings = () => {
        if (!alive) return;
        for (const control of controls) control.dispose();
        controls = [];
        const savedModel = api.storage.get("model", null);
        const colorMode = api.configuration.get("robotColorMode", "theme");
        const auto = api.configuration.get("autoMode", false);
        settingsHost.replaceChildren(
          section("Brain", "Uses the login you already have in Agents. Assistant chats stay out of the Agents tab.", [
            row("Provider", "Which Agents provider answers.", select("Provider", [{ value: "", label: "Active Agents provider" }, ...providers.map((provider) => ({ value: provider.id, label: provider.label }))], api.storage.get("providerInstanceId", ""), (value) => {
              api.storage.set("providerInstanceId", value);
              api.storage.remove("model");
              void loadModels();
            })),
            row("Model", "New chats use this model.", select("Model", [{ value: "", label: "Provider default" }, ...models.map((model) => ({ value: JSON.stringify({ providerID: model.providerID, modelID: model.modelID }), label: model.name || model.modelID }))], savedModel ? JSON.stringify({ providerID: savedModel.providerID, modelID: savedModel.modelID }) : "", (value) => {
              if (value) api.storage.set("model", JSON.parse(value));
              else api.storage.remove("model");
              renderSettings();
            })),
          ]),
          section("Permissions", auto ? "Auto mode is on: the assistant edits files, runs commands, and changes Arc without asking. Code edits apply without a diff." : "Reading files and editor context is always allowed.", [
            row("Auto mode", "Let the assistant act without asking for permission.", toggle("autoMode", false, "Auto mode"), { toggle: true }),
            ...CAPABILITIES.map((capability) => row(CAPABILITY_LABELS[capability], CAPABILITY_HINTS[capability], auto
              ? el("span", { className: "settings-row-description", text: "Allowed" })
              : configSelect(`permission.${capability}`, "ask", CAPABILITY_LABELS[capability], [
                { value: "ask", label: "Ask every time" },
                { value: "always", label: "Always allow" },
              ]))),
          ]),
          section("Robot", null, [
            row("Show the robot", "Drag it anywhere; double-click it to recenter.", toggle("showRobot", true, "Show the robot"), { toggle: true }),
            row("Size", null, (() => {
              const value = Number(api.configuration.get("robotSize", 1)) || 1;
              const output = el("output", { text: `${Math.round(value * 100)}%` });
              const range = el("input", { type: "range", min: String(ROBOT_SCALE.min), max: String(ROBOT_SCALE.max), step: String(ROBOT_SCALE.step), value: String(value), "aria-label": "Robot size" });
              range.addEventListener("input", () => {
                output.textContent = `${Math.round(Number(range.value) * 100)}%`;
                robot.style.setProperty("--arc-robot-scale", range.value);
              });
              range.addEventListener("change", () => api.configuration.update("robotSize", Number(range.value)));
              return el("span", { className: "arc-assistant-size" }, [range, output]);
            })()),
            row("Shape", null, configSelect("robotShape", "square", "Robot shape", ROBOT_SHAPES)),
            row("Color", "Follow the selected color theme, use its accent, or pick your own.", configSelect("robotColorMode", "theme", "Robot color", [
              { value: "theme", label: "Match theme" },
              { value: "accent", label: "Theme accent" },
              { value: "custom", label: "Custom" },
            ])),
            colorMode === "custom" ? row("Custom color", null, mountControl((holder) => api.ui.controls.colorPicker(holder, {
              label: "Robot",
              value: api.configuration.get("robotColor", DEFAULT_ROBOT_COLOR),
              onChange: (value) => api.configuration.update("robotColor", value),
            }))) : null,
            row("Follow selection", "The robot glides after the mouse while you select text, then returns.", toggle("followSelection", false, "Follow selection"), { toggle: true }),
            row("Position", null, actionButton("Recenter robot", () => recenter())),
          ]),
          section("Shortcuts", null, [
            row("Ask", "Opens the chat box at the mouse.", shortcut("ask", "Ask shortcut")),
            row("Talk", talkMode() === "toggle" ? "Press to start talking, press again to send." : "Hold to talk, release to send.", shortcut("talk", "Talk shortcut")),
          ]),
          section("Speech", "Model and engine come from Settings → Agents.", [
            row("Use the microphone", `${talkMode() === "toggle" ? "Press" : "Hold"} ${api.keybindings.format(shortcutFor("talk"))} to talk.`, toggle("allowSpeech", false, "Use the microphone"), { toggle: true }),
            row("Talk mode", "Hold the shortcut while you speak, or press once to start and again to stop. Clicking the robot also stops.", configSelect("talkMode", "hold", "Talk mode", [
              { value: "hold", label: "Hold to talk" },
              { value: "toggle", label: "Press to start and stop" },
            ])),
            row("Edit before sending", "Put the transcript in the chat box instead of sending it right away.", toggle("confirmSpeech", true, "Edit before sending"), { toggle: true }),
          ]),
        );
      };
      const loadModels = async () => {
        const providerId = api.storage.get("providerInstanceId", "") || (await api.agents.providerStatus().catch(() => null))?.instanceId;
        models = providerId ? await api.agents.models(providerId).catch(() => []) : [];
        renderSettings();
      };
      void api.agents.providers().then((list) => {
        providers = list.filter((provider) => provider.kind === "protocol");
        renderSettings();
      }).catch(() => undefined);
      void loadModels();
      renderChats();
      renderSettings();
      chatListeners.add(renderChats);
      settingsListeners.add(renderSettings);
      return () => {
        alive = false;
        chatListeners.delete(renderChats);
        settingsListeners.delete(renderSettings);
        for (const control of controls) control.dispose();
        page.remove();
      };
    },
  });

  return () => {
    unsubscribe?.();
    void speechSession?.cancel();
    for (const chatId of providerThreads.keys()) forgetProviderThread(chatId);
    for (const dispose of bindings.values()) dispose();
    if (moodTimer) api.timers.clearTimeout(moodTimer);
  };
}
