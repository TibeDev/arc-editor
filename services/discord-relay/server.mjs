import { createHash, randomBytes, randomInt, randomUUID } from "node:crypto";
import { createServer } from "node:http";
import { mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { pathToFileURL } from "node:url";

export const MAX_DISCORD_MESSAGE = 2000;
export const PENDING_TTL_MS = 10 * 60 * 1000;
export const PLUGIN_TIMEOUT_MS = 2000;
const CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
const DISCORD_API = "https://discord.com/api/v10";
const GATEWAY_INTENTS = (1 << 0) | (1 << 9) | (1 << 12) | (1 << 15);
const ARC_CATEGORY_NAME = "Arc Chats";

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

export function hashToken(token) {
  return createHash("sha256").update(String(token)).digest("hex");
}

export function parseBearerToken(header) {
  if (typeof header !== "string") return null;
  const match = /^Bearer\s+(.+)$/i.exec(header.trim());
  if (!match) return null;
  const token = match[1].trim();
  return token || null;
}

export function generatePairCode() {
  let code = "";
  for (let index = 0; index < 8; index += 1) code += CODE_ALPHABET[randomInt(0, CODE_ALPHABET.length)];
  return code;
}

export function normalizePairCode(code) {
  return String(code ?? "").toUpperCase().replaceAll(/[^A-Z0-9]/g, "");
}

export function formatPairCode(code) {
  const clean = normalizePairCode(code);
  if (clean.length === 8) return `${clean.slice(0, 4)}-${clean.slice(4)}`;
  return clean;
}

export function channelNameFromTitle(title) {
  const value = String(title ?? "").normalize("NFKD").toLowerCase()
    .replaceAll(/[^a-z0-9_-]+/g, "-")
    .replaceAll(/-+/g, "-")
    .replaceAll(/^-|-$/g, "")
    .slice(0, 100);
  return value || "arc-chat";
}

export function chatTitleFromChannelName(name) {
  const value = String(name ?? "").replaceAll(/[-_]+/g, " ").replaceAll(/\s+/g, " ").trim();
  if (!value) return "Discord chat";
  return value.charAt(0).toUpperCase() + value.slice(1);
}

export function findReusableChannel(channels, { categoryId, name, linkedIds }) {
  return (Array.isArray(channels) ? channels : []).find((channel) =>
    channel?.type === 0
    && channel.parent_id === categoryId
    && channel.name === name
    && !linkedIds.has(String(channel.id))) ?? null;
}

export function findDuplicateChannels(channels, { categoryId, name, channelId, linkedIds }) {
  return (Array.isArray(channels) ? channels : []).filter((channel) =>
    channel?.type === 0
    && channel.parent_id === categoryId
    && channel.name === name
    && String(channel.id) !== String(channelId)
    && !linkedIds.has(String(channel.id)));
}

export class PairingStore {
  constructor({ dataFile = null, pendingTtlMs = PENDING_TTL_MS, now = () => Date.now() } = {}) {
    this.dataFile = dataFile;
    this.pendingTtlMs = pendingTtlMs;
    this.now = now;
    this.pending = new Map();
    this.codes = new Map();
    this.entries = new Map();
    this.channelLinks = new Map();
    this.load();
  }

  load() {
    if (!this.dataFile) return;
    try {
      const parsed = JSON.parse(readFileSync(this.dataFile, "utf8"));
      const list = Array.isArray(parsed?.pairings) ? parsed.pairings : [];
      for (const item of list) {
        if (!item || typeof item.tokenHash !== "string" || typeof item.userId !== "string") continue;
        this.entries.set(item.tokenHash, {
          tokenHash: item.tokenHash,
          userId: item.userId,
          username: typeof item.username === "string" ? item.username : "",
          channelId: typeof item.channelId === "string" ? item.channelId : "",
          guildId: typeof item.guildId === "string" ? item.guildId : "",
          categoryId: typeof item.categoryId === "string" ? item.categoryId : "",
          createdAt: Number(item.createdAt) || 0,
          updatedAt: Number(item.updatedAt) || 0,
        });
      }
      const links = Array.isArray(parsed?.channelLinks) ? parsed.channelLinks : [];
      for (const item of links) {
        if (!item || typeof item.channelId !== "string" || typeof item.threadId !== "string" || typeof item.tokenHash !== "string") continue;
        this.channelLinks.set(item.channelId, {
          channelId: item.channelId,
          threadId: item.threadId,
          tokenHash: item.tokenHash,
          guildId: typeof item.guildId === "string" ? item.guildId : "",
          title: typeof item.title === "string" ? item.title : "",
          channelName: typeof item.channelName === "string" ? item.channelName : "",
          createdAt: Number(item.createdAt) || 0,
          updatedAt: Number(item.updatedAt) || 0,
        });
      }
    } catch (error) {
      if (error?.code !== "ENOENT") console.warn(`Discord relay: could not read DATA_FILE: ${error.message}`);
    }
  }

  save() {
    if (!this.dataFile) return;
    const directory = dirname(this.dataFile);
    if (directory) mkdirSync(directory, { recursive: true });
    const temporary = `${this.dataFile}.${process.pid}.tmp`;
    const data = { version: 2, pairings: [...this.entries.values()], channelLinks: [...this.channelLinks.values()] };
    writeFileSync(temporary, `${JSON.stringify(data, null, 2)}\n`, { mode: 0o600 });
    renameSync(temporary, this.dataFile);
  }

  cleanupExpired(now = this.now()) {
    for (const [hash, pending] of this.pending) {
      if (pending.expiresAt > now) continue;
      this.pending.delete(hash);
      if (this.codes.get(pending.code) === hash) this.codes.delete(pending.code);
    }
  }

  startPending() {
    const now = this.now();
    this.cleanupExpired(now);
    while (this.pending.size >= 1000) {
      const oldest = [...this.pending.values()].sort((a, b) => a.createdAt - b.createdAt)[0];
      if (!oldest) break;
      this.pending.delete(oldest.tokenHash);
      if (this.codes.get(oldest.code) === oldest.tokenHash) this.codes.delete(oldest.code);
    }
    const token = randomBytes(32).toString("base64url");
    const tokenHash = hashToken(token);
    let code = generatePairCode();
    while (this.codes.has(code)) code = generatePairCode();
    const expiresAt = now + this.pendingTtlMs;
    this.pending.set(tokenHash, { tokenHash, code, createdAt: now, expiresAt });
    this.codes.set(code, tokenHash);
    return { token, code: formatPairCode(code), expiresAt: new Date(expiresAt).toISOString() };
  }

  pairWithCode(code, user) {
    const now = this.now();
    this.cleanupExpired(now);
    const clean = normalizePairCode(code);
    const tokenHash = this.codes.get(clean);
    if (!tokenHash) return null;
    const pending = this.pending.get(tokenHash);
    if (!pending) {
      this.codes.delete(clean);
      return null;
    }
    const userId = String(user?.id ?? "");
    if (!userId) return null;
    const replaced = [];
    for (const [hash, record] of this.entries) {
      if (record.userId === userId && hash !== tokenHash) {
        replaced.push(hash);
        this.entries.delete(hash);
        for (const [channelId, link] of this.channelLinks) {
          if (link.tokenHash === hash) this.channelLinks.delete(channelId);
        }
      }
    }
    const record = {
      tokenHash,
      userId,
      username: String(user?.username ?? ""),
      channelId: String(user?.channelId ?? ""),
      guildId: String(user?.guildId ?? ""),
      categoryId: "",
      createdAt: now,
      updatedAt: now,
    };
    this.entries.set(tokenHash, record);
    this.pending.delete(tokenHash);
    this.codes.delete(clean);
    this.save();
    return { record, replaced };
  }

  getStatus(token) {
    this.cleanupExpired();
    const tokenHash = hashToken(token);
    const paired = this.entries.get(tokenHash);
    if (paired) {
      return { paired: true, user: { id: paired.userId, username: paired.username }, channelId: paired.channelId };
    }
    const pending = this.pending.get(tokenHash);
    if (pending) {
      return {
        paired: false,
        pending: true,
        code: formatPairCode(pending.code),
        expiresAt: new Date(pending.expiresAt).toISOString(),
        expiresAtMs: pending.expiresAt,
      };
    }
    return { paired: false, pending: false, expired: true };
  }

  getByDiscordUser(userId) {
    const id = String(userId ?? "");
    for (const record of this.entries.values()) {
      if (record.userId === id) return record;
    }
    return null;
  }

  getByHash(tokenHash) {
    return this.entries.get(tokenHash) ?? null;
  }

  updateChannel(tokenHash, channelId) {
    const record = this.entries.get(tokenHash);
    if (!record || !channelId || record.channelId === channelId) return;
    record.channelId = channelId;
    record.updatedAt = this.now();
    this.save();
  }

  setSync(tokenHash, { guildId, categoryId }) {
    const record = this.entries.get(tokenHash);
    if (!record) return false;
    record.guildId = String(guildId ?? "");
    record.categoryId = String(categoryId ?? "");
    record.updatedAt = this.now();
    for (const [channelId, link] of this.channelLinks) {
      if (link.tokenHash === tokenHash && link.guildId !== record.guildId) this.channelLinks.delete(channelId);
    }
    this.save();
    return true;
  }

  getChannelLink(channelId) {
    return this.channelLinks.get(String(channelId ?? "")) ?? null;
  }

  getLinkByThread(tokenHash, threadId) {
    for (const link of this.channelLinks.values()) {
      if (link.tokenHash === tokenHash && link.threadId === threadId) return link;
    }
    return null;
  }

  listChannelLinks(tokenHash) {
    return [...this.channelLinks.values()].filter((link) => link.tokenHash === tokenHash);
  }

  linkChannel(tokenHash, { channelId, threadId, guildId, title, channelName }) {
    const record = this.entries.get(tokenHash);
    if (!record || !channelId || !threadId) return null;
    const existing = this.channelLinks.get(channelId);
    if (existing && existing.tokenHash !== tokenHash) return null;
    const old = this.getLinkByThread(tokenHash, threadId);
    if (old && old.channelId !== channelId) this.channelLinks.delete(old.channelId);
    const now = this.now();
    const link = {
      channelId,
      threadId,
      tokenHash,
      guildId: String(guildId ?? record.guildId ?? ""),
      title: String(title ?? ""),
      channelName: String(channelName ?? ""),
      createdAt: old?.createdAt || now,
      updatedAt: now,
    };
    this.channelLinks.set(channelId, link);
    this.save();
    return link;
  }

  removeChannelLink(channelId) {
    const link = this.channelLinks.get(String(channelId ?? ""));
    if (!link) return null;
    this.channelLinks.delete(link.channelId);
    this.save();
    return link;
  }

  removeLinkByThread(tokenHash, threadId) {
    const link = this.getLinkByThread(tokenHash, threadId);
    if (!link) return null;
    this.channelLinks.delete(link.channelId);
    this.save();
    return link;
  }

  unlinkChannelsByToken(tokenHash) {
    for (const [channelId, link] of this.channelLinks) {
      if (link.tokenHash === tokenHash) this.channelLinks.delete(channelId);
    }
    this.save();
  }

  unpairByToken(token) {
    const tokenHash = hashToken(token);
    const removed = this.entries.get(tokenHash) ?? null;
    this.entries.delete(tokenHash);
    for (const [channelId, link] of this.channelLinks) {
      if (link.tokenHash === tokenHash) this.channelLinks.delete(channelId);
    }
    const pending = this.pending.get(tokenHash);
    if (pending) {
      this.pending.delete(tokenHash);
      if (this.codes.get(pending.code) === tokenHash) this.codes.delete(pending.code);
    }
    if (removed) this.save();
    return removed;
  }

  unpairByDiscordUser(userId) {
    const id = String(userId ?? "");
    const removed = [];
    for (const [hash, record] of this.entries) {
      if (record.userId !== id) continue;
      removed.push(record);
      this.entries.delete(hash);
      for (const [channelId, link] of this.channelLinks) {
        if (link.tokenHash === hash) this.channelLinks.delete(channelId);
      }
    }
    if (removed.length) this.save();
    return removed;
  }
}

export const DISCORD_COMMANDS = [
  {
    name: "pair",
    description: "Pair this Discord account with Arc using a code.",
    options: [{ type: 3, name: "code", description: "Pairing code shown in Arc", required: true }],
    contexts: [0],
    integration_types: [0],
  },
  {
    name: "new",
    description: "Start a new Arc chat.",
    options: [{ type: 3, name: "title", description: "Chat title", required: false }],
    contexts: [0],
    integration_types: [0],
  },
  {
    name: "status",
    description: "Show Arc bridge status.",
    contexts: [0],
    integration_types: [0],
  },
  {
    name: "stop",
    description: "Stop the active Arc chat.",
    contexts: [0],
    integration_types: [0],
  },
  {
    name: "unpair",
    description: "Unpair this Discord account from Arc.",
    contexts: [0],
    integration_types: [0],
  },
  {
    name: "clear",
    description: "Clear Discord messages in this chat. Arc chats stay untouched.",
    contexts: [0],
    integration_types: [0],
  },
];

export function buildApprovalComponents(approvalId) {
  return [
    {
      type: 1,
      components: [
        { type: 2, style: 1, label: "Allow once", custom_id: `arc:a:${approvalId}` },
        { type: 2, style: 4, label: "Reject", custom_id: `arc:r:${approvalId}` },
      ],
    },
  ];
}

export class StreamHub {
  constructor() {
    this.byHash = new Map();
    this.pending = new Map();
  }

  add(tokenHash, stream) {
    if (!this.byHash.has(tokenHash)) this.byHash.set(tokenHash, new Set());
    this.byHash.get(tokenHash).add(stream);
  }

  remove(tokenHash, stream) {
    const set = this.byHash.get(tokenHash);
    if (!set) return;
    set.delete(stream);
    if (!set.size) this.byHash.delete(tokenHash);
  }

  has(tokenHash) {
    return (this.byHash.get(tokenHash)?.size ?? 0) > 0;
  }

  broadcast(tokenHash, event) {
    const set = this.byHash.get(tokenHash);
    if (!set || !set.size) return 0;
    const frame = `data: ${JSON.stringify(event)}\n\n`;
    let sent = 0;
    for (const stream of set) {
      try {
        stream.res.write(frame);
        sent += 1;
      } catch {
        this.remove(tokenHash, stream);
      }
    }
    return sent;
  }

  closeHash(tokenHash, event) {
    const set = this.byHash.get(tokenHash);
    if (!set) return;
    if (event) {
      const frame = `data: ${JSON.stringify(event)}\n\n`;
      for (const stream of set) {
        try {
          stream.res.write(frame);
        } catch {
          // ignore
        }
      }
    }
    for (const stream of set) {
      try {
        stream.close?.();
      } catch {
        // ignore
      }
    }
    this.byHash.delete(tokenHash);
  }

  request(tokenHash, payload, timeoutMs) {
    const requestId = randomUUID();
    return new Promise((resolve) => {
      const timer = setTimeout(() => {
        this.pending.delete(requestId);
        resolve(null);
      }, timeoutMs);
      timer.unref?.();
      this.pending.set(requestId, {
        tokenHash,
        resolve: (response) => {
          clearTimeout(timer);
          this.pending.delete(requestId);
          resolve(response);
        },
      });
      const sent = this.broadcast(tokenHash, { ...payload, requestId });
      if (!sent) {
        clearTimeout(timer);
        this.pending.delete(requestId);
        resolve(null);
      }
    });
  }

  resolve(tokenHash, requestId, response) {
    const pending = this.pending.get(requestId);
    if (!pending || pending.tokenHash !== tokenHash) return false;
    pending.resolve(response);
    return true;
  }
}

function createDiscordApi(token, fetchImpl = fetch) {
  const headers = {
    authorization: `Bot ${token}`,
    "user-agent": "DiscordBot (https://github.com/arc-ide, 1.0.0)",
  };
  const request = async (method, path, body) => {
    const attempt = async () => {
      const requestHeaders = { ...headers };
      if (body !== undefined) requestHeaders["content-type"] = "application/json";
      const response = await fetchImpl(`${DISCORD_API}${path}`, {
        method,
        headers: requestHeaders,
        body: body === undefined ? undefined : JSON.stringify(body),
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
      return { response, data };
    };
    let result = await attempt();
    if (result.response.status === 429) {
      const retryAfter = Number(result.data?.retry_after ?? 1);
      await new Promise((resolve) => {
        setTimeout(resolve, Math.min(5000, Math.max(250, retryAfter * 1000)));
      });
      result = await attempt();
    }
    if (!result.response.ok) {
      const message = result.data?.message || `Discord API returned ${result.response.status}`;
      const error = new Error(message);
      error.status = result.response.status;
      throw error;
    }
    return result.data;
  };
  return {
    request,
    getApplication: () => request("GET", "/applications/@me"),
    getGateway: () => request("GET", "/gateway/bot"),
    putCommands: (applicationId, commands) => request("PUT", `/applications/${applicationId}/commands`, commands),
    listGuilds: () => request("GET", "/users/@me/guilds"),
    listChannels: (guildId) => request("GET", `/guilds/${guildId}/channels`),
    createChannel: (guildId, payload) => request("POST", `/guilds/${guildId}/channels`, payload),
    modifyChannel: (channelId, payload) => request("PATCH", `/channels/${channelId}`, payload),
    deleteChannel: (channelId) => request("DELETE", `/channels/${channelId}`),
    sendMessage: (channelId, payload) => request("POST", `/channels/${channelId}/messages`, payload),
    getChannelMessages: (channelId, { before, limit = 100 } = {}) => {
      const params = new URLSearchParams({ limit: String(limit) });
      if (before) params.set("before", before);
      return request("GET", `/channels/${channelId}/messages?${params.toString()}`);
    },
    deleteMessage: (channelId, messageId) => request("DELETE", `/channels/${channelId}/messages/${messageId}`),
    respondInteraction: (interactionId, interactionToken, payload) =>
      request("POST", `/interactions/${interactionId}/${interactionToken}/callback`, payload),
  };
}

function readJson(req) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on("data", (chunk) => {
      size += chunk.length;
      if (size > 1024 * 1024) {
        reject(new Error("Request body too large."));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on("end", () => {
      if (!chunks.length) {
        resolve({});
        return;
      }
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString("utf8")));
      } catch {
        reject(new Error("Invalid JSON body."));
      }
    });
    req.on("error", reject);
  });
}

function ephemeral(content, components) {
  const data = { content: String(content ?? "").slice(0, 2000), flags: 64 };
  if (Array.isArray(components) && components.length) data.components = components;
  return { type: 4, data };
}

function offlineNoticeAllowed(map, userId, now, windowMs = 10000) {
  const previous = map.get(userId) ?? 0;
  if (now - previous < windowMs) return false;
  map.set(userId, now);
  return true;
}

export async function purgeBotMessages({ channelId, botUserId, getChannelMessages, deleteMessage, maxPages = 50, includeAll = false }) {
  if (!channelId || !botUserId || typeof getChannelMessages !== "function" || typeof deleteMessage !== "function") return 0;
  let deleted = 0;
  let before = null;
  for (let page = 0; page < maxPages; page += 1) {
    const batch = await getChannelMessages(channelId, { before, limit: 100 });
    if (!Array.isArray(batch) || !batch.length) break;
    for (const message of batch) {
      if (!includeAll && message?.author?.id !== botUserId) continue;
      try {
        await deleteMessage(channelId, message.id);
        deleted += 1;
      } catch (error) {
        console.warn(`Discord relay: could not delete message: ${error.message}`);
      }
    }
    before = batch.at(-1)?.id ?? null;
    if (batch.length < 100 || !before) break;
  }
  return deleted;
}

export function createRelayApp({ store, discord, inviteUrl = "", pluginTimeoutMs = PLUGIN_TIMEOUT_MS, clock = () => Date.now() }) {
  const hub = new StreamHub();
  const approvalMessages = new Map();
  const offlineNotices = new Map();
  const pendingChannelCreates = new Map();

  const buildSyncState = (record) => ({
    guildId: record?.guildId || "",
    categoryId: record?.categoryId || "",
    links: record ? store.listChannelLinks(record.tokenHash).map((link) => ({
      channelId: link.channelId,
      threadId: link.threadId,
      guildId: link.guildId,
      title: link.title,
      channelName: link.channelName,
    })) : [],
  });

  const resolveSendChannel = (record, channelId) => {
    const requested = typeof channelId === "string" ? channelId.trim() : "";
    if (!requested) {
      const error = new Error("Discord direct messages are disabled. Enable server sync and use a synced Arc Chats channel.");
      error.status = 409;
      throw error;
    }
    const link = store.getChannelLink(requested);
    if (!link || link.tokenHash !== record.tokenHash) {
      const error = new Error("Unknown synced channel.");
      error.status = 409;
      throw error;
    }
    return requested;
  };

  const corsHeaders = {
    "access-control-allow-origin": "*",
    "access-control-allow-methods": "GET, POST, OPTIONS",
    "access-control-allow-headers": "authorization, content-type",
  };

  const sendJson = (res, status, body) => {
    res.writeHead(status, { ...corsHeaders, "content-type": "application/json; charset=utf-8" });
    res.end(JSON.stringify(body));
  };

  const authenticate = (req) => {
    const token = parseBearerToken(req.headers.authorization);
    if (!token) return null;
    return { token, record: store.getByHash(hashToken(token)) };
  };

  const sendDirectMessage = (channelId, payload) =>
    discord.sendMessage(channelId, {
      ...payload,
      allowed_mentions: { parse: [] },
    });

  const notifyUser = async (userId, channelId, content, replyTo, key = "notice") => {
    if (!offlineNoticeAllowed(offlineNotices, `${key}:${userId}`, clock())) return;
    try {
      const payload = { content };
      if (replyTo) payload.message_reference = { message_id: replyTo, fail_if_not_exists: false };
      await sendDirectMessage(channelId, payload);
    } catch (error) {
      console.warn(`Discord relay: channel notice failed: ${error.message}`);
    }
  };

  const openEvents = (req, res, token) => {
    const tokenHash = hashToken(token);
    const status = store.getStatus(token);
    res.writeHead(200, {
      ...corsHeaders,
      "content-type": "text/event-stream; charset=utf-8",
      "cache-control": "no-cache, no-transform",
      connection: "keep-alive",
    });
    res.flushHeaders?.();
    const stream = {
      res,
      timers: [],
      close: () => {
        for (const timer of stream.timers) clearTimeout(timer);
        clearInterval(stream.heartbeat);
        try {
          res.end();
        } catch {
          // ignore
        }
      },
    };
    const writeEvent = (event) => {
      res.write(`data: ${JSON.stringify(event)}\n\n`);
    };
    if (!status.paired && !status.pending) {
      writeEvent({ type: "hello", paired: false, pending: false, expired: true });
      res.end();
      return;
    }
    stream.heartbeat = setInterval(() => {
      try {
        res.write(": ping\n\n");
      } catch {
        stream.close();
      }
    }, 20000);
    stream.heartbeat.unref?.();
    hub.add(tokenHash, stream);
    req.on("close", () => {
      clearInterval(stream.heartbeat);
      for (const timer of stream.timers) clearTimeout(timer);
      hub.remove(tokenHash, stream);
    });
    if (status.paired) {
      const record = store.getByHash(tokenHash);
      writeEvent({ type: "hello", paired: true, user: status.user, sync: buildSyncState(record) });
      return;
    }
    writeEvent({
      type: "hello",
      paired: false,
      pending: true,
      code: status.code,
      expiresAt: status.expiresAt,
      inviteUrl,
    });
    const remaining = Math.max(0, (status.expiresAtMs ?? clock()) - clock()) + 50;
    const expiryTimer = setTimeout(() => {
      const current = store.getStatus(token);
      if (current.paired || current.pending) return;
      hub.closeHash(tokenHash, { type: "unpaired", reason: "Pairing code expired. Start pairing again." });
    }, remaining);
    expiryTimer.unref?.();
    stream.timers.push(expiryTimer);
  };

  const updateApprovalMessage = async (interaction, approvalId, decision, result) => {
    const cached = approvalMessages.get(approvalId);
    const outcome = decision === "once" ? "Allowed once." : "Rejected.";
    if (result.ok) approvalMessages.delete(approvalId);
    if (cached) {
      return {
        type: 7,
        data: {
          content: `${cached.content}\n\n${result.ok ? outcome : `Could not apply: ${result.error || "Arc did not answer."}`}`,
          components: [],
        },
      };
    }
    return {
      type: 4,
      data: {
        content: result.ok ? outcome : `Could not apply approval: ${result.error || "Arc did not answer."}`,
        flags: 64,
      },
    };
  };

  const respondComponent = async (interaction) => {
    const customId = String(interaction.data?.custom_id ?? "");
    const userId = interaction.member?.user?.id ?? interaction.user?.id ?? "";
    const isApproval = customId.startsWith("arc:a:") || customId.startsWith("arc:r:");
    const check = async () => {
      const record = store.getByDiscordUser(userId);
      if (!record) {
        return { error: "Pair first: get a code in the Arc Discord plugin and run /pair code:CODE in a server channel." };
      }
      if (!hub.has(record.tokenHash)) {
        return { error: "Arc is offline. Open Arc and try again." };
      }
      return { record };
    };
    if (isApproval) {
      const decision = customId.startsWith("arc:a:") ? "once" : "reject";
      const approvalId = customId.slice("arc:a:".length);
      const gate = await check();
      if (gate.error) {
        return { type: 4, data: { content: gate.error, flags: 64 } };
      }
      const result = await hub.request(
        gate.record.tokenHash,
        { type: "approval", approvalId, decision },
        pluginTimeoutMs,
      );
      if (!result) {
        return {
          type: 4,
          data: { content: "Arc did not respond. The approval was not applied. Try again from Arc.", flags: 64 },
        };
      }
      return updateApprovalMessage(interaction, approvalId, decision, result);
    }
    return { type: 4, data: { content: "Unknown Discord component.", flags: 64 } };
  };

  const respondCommand = async (interaction) => {
    const name = String(interaction.data?.name ?? "");
    const userId = interaction.member?.user?.id ?? interaction.user?.id ?? "";
    const username = interaction.member?.user?.username ?? interaction.user?.username ?? "";
    const guildId = interaction.guild_id ?? "";
    const channelId = interaction.channel_id ?? interaction.channel?.id ?? "";
    if (!guildId) return ephemeral("Use Arc commands in a text channel in your Discord server.");
    const link = store.getChannelLink(channelId);
    if (name === "pair") {
      const codeOption = (interaction.data?.options ?? []).find((option) => option.name === "code");
      const code = String(codeOption?.value ?? "");
      const paired = store.pairWithCode(code, { id: userId, username, channelId, guildId });
      if (!paired) return ephemeral("Pairing code is invalid or expired. Start pairing in Arc.");
      hub.broadcast(paired.record.tokenHash, {
        type: "paired",
        user: { id: paired.record.userId, username: paired.record.username },
        sync: buildSyncState(paired.record),
      });
      for (const oldHash of paired.replaced) {
        hub.closeHash(oldHash, { type: "unpaired", reason: "This Discord account paired with another Arc window." });
      }
      return ephemeral("Paired with Arc and linked to this server. Open the Arc Discord plugin; it creates the Arc Chats category and syncs your chats.");
    }
    if (name === "unpair") {
      const removed = store.unpairByDiscordUser(userId);
      if (!removed.length) return ephemeral("This Discord account is not paired with Arc.");
      for (const record of removed) {
        hub.closeHash(record.tokenHash, { type: "unpaired", reason: "Unpaired from Discord." });
      }
      return ephemeral("Unpaired from Arc.");
    }
    const record = store.getByDiscordUser(userId);
    if (!record) return ephemeral("Pair first: get a code in the Arc Discord plugin and run /pair code:CODE in a server channel.");
    if (guildId && link && link.tokenHash !== record.tokenHash) {
      return ephemeral("This channel is linked to another Arc pairing.");
    }
    if (guildId && !link && !(name === "new" && record.guildId === guildId)) {
      return ephemeral("This channel is not linked to an Arc chat. Use a channel inside the Arc Chats category.");
    }
    if (name === "clear") {
      if (!channelId) return ephemeral("No Discord chat channel found.");
      hub.broadcast(record.tokenHash, { type: "clear", threadId: link?.threadId ?? "", channelId });
      const botUserId = String(interaction.application_id ?? interaction.application?.id ?? "");
      const includeAll = Boolean(guildId);
      void (async () => {
        try {
          await purgeBotMessages({
            channelId,
            botUserId,
            includeAll,
            getChannelMessages: (id, options) => discord.getChannelMessages?.(id, options),
            deleteMessage: (id, messageId) => discord.deleteMessage?.(id, messageId),
          });
        } catch (error) {
          console.warn(`Discord relay: clear failed: ${error instanceof Error ? error.message : String(error)}`);
        }
      })();
      return ephemeral(guildId
        ? "Clearing Discord messages in this channel. Your Arc chat and history were not changed."
        : "Clearing Discord chat messages. Your Arc chat and history were not changed. Discord only lets the bot delete its own messages, not your messages.");
    }
    if (!["new", "status", "stop"].includes(name)) {
      return ephemeral("Unknown Arc command.");
    }
    if (!hub.has(record.tokenHash)) return ephemeral("Arc is offline. Open Arc and try again.");
    if (name === "new") {
      const titleOption = (interaction.data?.options ?? []).find((option) => option.name === "title");
      const title = typeof titleOption?.value === "string" ? titleOption.value : "";
      const result = await hub.request(record.tokenHash, { type: "command", command: "new", title, channelId }, pluginTimeoutMs);
      if (!result) return ephemeral("Arc did not respond. Open Arc and try again.");
      if (!result.ok) return ephemeral(`Could not create a chat: ${result.error || "Unknown error"}`);
      return ephemeral(`Started chat: ${result.title || "Untitled chat"}`);
    }
    const result = await hub.request(
      record.tokenHash,
      { type: "command", command: name, threadId: link?.threadId ?? "", channelId },
      pluginTimeoutMs,
    );
    if (!result) return ephemeral("Arc did not respond. Open Arc and try again.");
    if (!result.ok) return ephemeral(`Command failed: ${result.error || "Unknown error"}`);
    return ephemeral(result.text || "Done.");
  };

  const handleInteraction = async (interaction) => {
    if (!interaction || !interaction.id || !interaction.token) return;
    let payload;
    try {
      if (interaction.type === 2) payload = await respondCommand(interaction);
      else if (interaction.type === 3) payload = await respondComponent(interaction);
      else return;
    } catch (error) {
      payload = { type: 4, data: { content: `Arc bridge error: ${error.message}`.slice(0, 2000), flags: 64 } };
    }
    try {
      await discord.respondInteraction(interaction.id, interaction.token, payload);
    } catch (error) {
      console.warn(`Discord relay: interaction response failed: ${error.message}`);
    }
  };

  const handleMessageCreate = async (message) => {
    if (!message || !message.id || !message.channel_id || !message.author?.id) return;
    if (message.author.bot || message.webhook_id) return;
    if (!message.guild_id) return;
    if (typeof message.content !== "string" || !message.content.trim()) return;
    const link = store.getChannelLink(message.channel_id);
    if (!link) return;
    const record = store.getByHash(link.tokenHash);
    if (!record || record.userId !== message.author.id) return;
    const sent = hub.broadcast(record.tokenHash, {
      type: "message",
      messageId: message.id,
      text: message.content,
      replyToMessageId: message.message_reference?.message_id ?? null,
      channelId: message.channel_id,
      threadId: link.threadId,
      serverChannel: true,
    });
    if (!sent) {
      await notifyUser(
        message.author.id,
        message.channel_id,
        "Arc is offline. Your message was not queued. Open Arc and try again.",
        message.id,
        `offline:${message.channel_id}`,
      );
    }
  };

  const handleChannelCreate = async (channel) => {
    if (!channel || channel.type !== 0 || !channel.guild_id || !channel.parent_id) return;
    for (const record of store.entries.values()) {
      if (record.guildId !== channel.guild_id || record.categoryId !== channel.parent_id) continue;
      if (store.getChannelLink(channel.id)) continue;
      const name = String(channel.name ?? "");
      const key = `${record.tokenHash}:${name}`;
      const pending = pendingChannelCreates.get(key) ?? 0;
      if (pending > 0) {
        if (pending === 1) pendingChannelCreates.delete(key);
        else pendingChannelCreates.set(key, pending - 1);
        continue;
      }
      hub.broadcast(record.tokenHash, {
        type: "channel-created",
        channelId: channel.id,
        name,
        guildId: channel.guild_id,
        categoryId: channel.parent_id,
      });
    }
  };

  const handleChannelUpdate = async (channel) => {
    if (!channel?.id) return;
    const link = store.getChannelLink(channel.id);
    if (!link) return;
    const name = String(channel.name ?? "");
    if (!name || link.channelName === name) return;
    link.channelName = name;
    link.updatedAt = clock();
    store.save();
    hub.broadcast(link.tokenHash, { type: "channel-updated", channelId: channel.id, name, threadId: link.threadId });
  };

  const handleChannelDelete = async (channel) => {
    if (!channel?.id) return;
    const link = store.removeChannelLink(channel.id);
    if (!link) return;
    hub.broadcast(link.tokenHash, { type: "channel-deleted", channelId: channel.id, threadId: link.threadId });
  };

  const handleSyncRequest = async (req, res, auth, body) => {
    try {
      if (req.url) {
        const url = new URL(req.url, "http://relay.local");
        if (url.pathname === "/sync/enable") {
          const guildId = String(body?.guildId ?? "").trim();
          if (!guildId) return sendJson(res, 400, { error: "A Discord server id is required." });
          const channels = await discord.listChannels(guildId);
          let category = (Array.isArray(channels) ? channels : []).find((channel) => channel.type === 4 && channel.name === ARC_CATEGORY_NAME);
          if (!category) category = await discord.createChannel(guildId, { name: ARC_CATEGORY_NAME, type: 4 });
          store.setSync(auth.record.tokenHash, { guildId, categoryId: String(category.id) });
          sendJson(res, 200, { ok: true, sync: buildSyncState(auth.record) });
          return;
        }
        if (url.pathname === "/sync/channel") {
          const threadId = String(body?.threadId ?? "").trim();
          const title = String(body?.title ?? "Untitled chat").trim() || "Untitled chat";
          let channelId = typeof body?.channelId === "string" ? body.channelId.trim() : "";
          if (!threadId) return sendJson(res, 400, { error: "A chat id is required." });
          if (!auth.record.guildId || !auth.record.categoryId) {
            return sendJson(res, 409, { error: "Enable server sync first." });
          }
          const existingByThread = store.getLinkByThread(auth.record.tokenHash, threadId);
          if (!channelId && existingByThread) channelId = existingByThread.channelId;
          const desired = channelNameFromTitle(title);
          let pendingKey = "";
          let channels = null;
          const loadChannels = async () => {
            if (!channels) channels = await discord.listChannels(auth.record.guildId);
            return channels;
          };
          const linkedIds = new Set(store.listChannelLinks(auth.record.tokenHash).map((link) => link.channelId));
          try {
            const existingByChannel = channelId ? store.getChannelLink(channelId) : null;
            if (existingByChannel && existingByChannel.tokenHash !== auth.record.tokenHash) {
              return sendJson(res, 409, { error: "That Discord channel is linked to another pairing." });
            }
            if (existingByChannel && existingByChannel.threadId !== threadId) {
              return sendJson(res, 409, { error: "That Discord channel is already linked to another chat." });
            }
            let knownName = existingByChannel?.channelName ?? "";
            if (!channelId) {
              const reusable = findReusableChannel(await loadChannels(), {
                categoryId: auth.record.categoryId,
                name: desired,
                linkedIds,
              });
              if (reusable) {
                channelId = String(reusable.id);
                knownName = desired;
              } else {
                pendingKey = `${auth.record.tokenHash}:${desired}`;
                pendingChannelCreates.set(pendingKey, (pendingChannelCreates.get(pendingKey) ?? 0) + 1);
                const created = await discord.createChannel(auth.record.guildId, {
                  name: desired,
                  type: 0,
                  parent_id: auth.record.categoryId,
                });
                channelId = String(created.id);
                knownName = desired;
              }
            }
            if (channelId && knownName !== desired) {
              await discord.modifyChannel(channelId, { name: desired });
            }
            const link = store.linkChannel(auth.record.tokenHash, {
              channelId,
              threadId,
              guildId: auth.record.guildId,
              title,
              channelName: desired,
            });
            if (!link) return sendJson(res, 409, { error: "Could not link that Discord channel." });
            if (body?.cleanup) {
              const duplicates = findDuplicateChannels(await loadChannels(), {
                categoryId: auth.record.categoryId,
                name: desired,
                channelId,
                linkedIds,
              });
              for (const duplicate of duplicates) {
                if (store.getChannelLink(String(duplicate.id))) continue;
                try {
                  await discord.deleteChannel(String(duplicate.id));
                } catch (error) {
                  if (error?.status !== 404) console.warn(`Discord relay: could not remove duplicate channel: ${error.message}`);
                }
              }
            }
            sendJson(res, 200, { ok: true, channelId, channelName: desired, link });
          } catch (error) {
            sendJson(res, 502, { error: `Discord channel sync failed: ${error.message}` });
          } finally {
            if (pendingKey) {
              const pending = pendingChannelCreates.get(pendingKey) ?? 0;
              if (pending <= 1) pendingChannelCreates.delete(pendingKey);
              else pendingChannelCreates.set(pendingKey, pending - 1);
            }
          }
          return;
        }
        if (url.pathname === "/sync/delete") {
          const threadId = String(body?.threadId ?? "").trim();
          if (!threadId) return sendJson(res, 400, { error: "A chat id is required." });
          const link = store.removeLinkByThread(auth.record.tokenHash, threadId);
          if (!link) return sendJson(res, 200, { ok: true, deleted: false });
          try {
            await discord.deleteChannel(link.channelId);
          } catch (error) {
            if (error?.status !== 404) return sendJson(res, 502, { error: `Discord channel delete failed: ${error.message}` });
          }
          sendJson(res, 200, { ok: true, deleted: true });
          return;
        }
      }
      sendJson(res, 404, { error: "Not found." });
    } catch (error) {
      sendJson(res, 502, { error: `Discord server sync failed: ${error.message}` });
    }
  };

  const handleHttp = async (req, res) => {
    const url = new URL(req.url || "/", "http://relay.local");
    if (req.method === "OPTIONS") {
      res.writeHead(204, corsHeaders);
      res.end();
      return;
    }
    if (req.method === "GET" && url.pathname === "/health") {
      sendJson(res, 200, { ok: true });
      return;
    }
    if (req.method === "GET" && url.pathname === "/events") {
      const token = url.searchParams.get("token");
      if (!token) {
        sendJson(res, 401, { error: "Missing token." });
        return;
      }
      openEvents(req, res, token);
      return;
    }
    if (req.method === "POST" && url.pathname === "/pair/start") {
      const pending = store.startPending();
      sendJson(res, 200, { ...pending, inviteUrl });
      return;
    }
    if (req.method === "GET" && url.pathname === "/guilds") {
      const auth = authenticate(req);
      if (!auth?.record) {
        sendJson(res, 401, { error: "Unauthorized." });
        return;
      }
      try {
        const guilds = await discord.listGuilds();
        sendJson(res, 200, {
          guilds: (Array.isArray(guilds) ? guilds : []).map((guild) => ({
            id: String(guild.id),
            name: String(guild.name ?? "Discord server"),
            icon: guild.icon ?? null,
          })),
        });
      } catch (error) {
        sendJson(res, 502, { error: `Could not list Discord servers: ${error.message}` });
      }
      return;
    }
    if (req.method !== "POST") {
      sendJson(res, 404, { error: "Not found." });
      return;
    }
    if (!["/send", "/respond", "/unpair", "/sync/enable", "/sync/channel", "/sync/delete"].includes(url.pathname)) {
      sendJson(res, 404, { error: "Not found." });
      return;
    }
    const auth = authenticate(req);
    if (!auth?.record) {
      sendJson(res, 401, { error: "Unauthorized." });
      return;
    }
    let body;
    try {
      body = await readJson(req);
    } catch (error) {
      sendJson(res, 400, { error: error.message });
      return;
    }
    if (url.pathname === "/unpair") {
      store.unpairByToken(auth.token);
      hub.closeHash(hashToken(auth.token), { type: "unpaired", reason: "Unpaired from Arc." });
      sendJson(res, 200, { ok: true });
      return;
    }
    if (url.pathname.startsWith("/sync/")) {
      await handleSyncRequest(req, res, auth, body);
      return;
    }
    if (url.pathname === "/respond") {
      const requestId = typeof body?.requestId === "string" ? body.requestId : "";
      if (!requestId || !body?.response || typeof body.response !== "object") {
        sendJson(res, 400, { error: "Invalid response." });
        return;
      }
      const accepted = hub.resolve(hashToken(auth.token), requestId, body.response);
      sendJson(res, accepted ? 200 : 404, accepted ? { ok: true } : { error: "Unknown request." });
      return;
    }
    if (body?.type === "approval") {
      const approvalId = typeof body.approvalId === "string" ? body.approvalId : "";
      const text = typeof body.text === "string" ? body.text.trim() : "";
      if (!approvalId || approvalId.length > 90 || !text || text.length > MAX_DISCORD_MESSAGE) {
        sendJson(res, 400, { error: "Invalid approval message." });
        return;
      }
      let channelId;
      try {
        channelId = resolveSendChannel(auth.record, body.channelId);
      } catch (error) {
        sendJson(res, error.status || 409, { error: error.message });
        return;
      }
      try {
        const sent = await sendDirectMessage(channelId, {
          content: text,
          components: buildApprovalComponents(approvalId),
        });
        approvalMessages.set(approvalId, {
          channelId,
          messageId: sent.id,
          content: text,
        });
        sendJson(res, 200, { ok: true, messageIds: [sent.id] });
      } catch (error) {
        sendJson(res, 502, { error: `Discord send failed: ${error.message}` });
      }
      return;
    }
    const text = typeof body?.text === "string" ? body.text.trim() : "";
    if (!text) {
      sendJson(res, 400, { error: "Message text is required." });
      return;
    }
    let channelId;
    try {
      channelId = resolveSendChannel(auth.record, body.channelId);
    } catch (error) {
      sendJson(res, error.status || 409, { error: error.message });
      return;
    }
    const chunks = chunkText(text, MAX_DISCORD_MESSAGE);
    const messageIds = [];
    let replyTo = typeof body?.replyToMessageId === "string" && body.replyToMessageId ? body.replyToMessageId : null;
    try {
      for (const chunk of chunks) {
        const payload = { content: chunk };
        if (replyTo) payload.message_reference = { message_id: replyTo, fail_if_not_exists: false };
        const sent = await sendDirectMessage(channelId, payload);
        if (sent?.id) messageIds.push(sent.id);
        replyTo = null;
      }
      sendJson(res, 200, { ok: true, messageIds });
    } catch (error) {
      sendJson(res, 502, { error: `Discord send failed: ${error.message}` });
    }
  };

  return {
    hub,
    approvalMessages,
    handleHttp,
    handleInteraction,
    handleMessageCreate,
    handleChannelCreate,
    handleChannelUpdate,
    handleChannelDelete,
    openEvents,
  };
}

class DiscordGateway {
  constructor({ token, api, onMessage, onInteraction, onChannelCreate, onChannelUpdate, onChannelDelete }) {
    this.token = token;
    this.api = api;
    this.onMessage = onMessage;
    this.onInteraction = onInteraction;
    this.onChannelCreate = onChannelCreate;
    this.onChannelUpdate = onChannelUpdate;
    this.onChannelDelete = onChannelDelete;
    this.ws = null;
    this.gatewayUrl = "wss://gateway.discord.gg";
    this.sessionId = null;
    this.resumeUrl = null;
    this.seq = null;
    this.heartbeatTimer = null;
    this.reconnectTimer = null;
    this.ack = true;
    this.closed = false;
    this.fatal = false;
  }

  async start() {
    const gateway = await this.api.getGateway();
    if (gateway?.url) this.gatewayUrl = gateway.url;
    this.connect();
  }

  connect() {
    if (this.closed || this.fatal) return;
    const base = (this.sessionId && this.resumeUrl) || this.gatewayUrl;
    const url = new URL(base);
    url.protocol = "wss:";
    url.searchParams.set("v", "10");
    url.searchParams.set("encoding", "json");
    const ws = new WebSocket(url.toString());
    this.ws = ws;
    ws.onmessage = (event) => {
      if (this.ws !== ws) return;
      let payload;
      try {
        payload = JSON.parse(String(event.data));
      } catch {
        return;
      }
      this.handlePayload(payload);
    };
    ws.onclose = (event) => {
      if (this.ws !== ws) return;
      this.ws = null;
      this.clearHeartbeat();
      this.handleClose(event.code);
    };
    ws.onerror = () => {
    };
  }

  clearHeartbeat() {
    if (this.heartbeatTimer) clearInterval(this.heartbeatTimer);
    this.heartbeatTimer = null;
  }

  send(payload) {
    if (!this.ws || this.ws.readyState !== 1) return;
    try {
      this.ws.send(JSON.stringify(payload));
    } catch {
      // ignore
    }
  }

  heartbeat() {
    if (!this.ack) {
      try {
        this.ws?.close(4000, "heartbeat timeout");
      } catch {
        // ignore
      }
      return;
    }
    this.ack = false;
    this.send({ op: 1, d: this.seq });
  }

  handlePayload(payload) {
    const { op, d, s, t } = payload ?? {};
    if (typeof s === "number") this.seq = s;
    if (op === 10) {
      this.clearHeartbeat();
      this.ack = true;
      this.heartbeatTimer = setInterval(() => this.heartbeat(), d?.heartbeat_interval ?? 41250);
      this.heartbeatTimer.unref?.();
      if (this.sessionId && this.seq !== null) {
        this.send({ op: 6, d: { token: this.token, session_id: this.sessionId, seq: this.seq } });
      } else {
        this.send({
          op: 2,
          d: {
            token: this.token,
            intents: GATEWAY_INTENTS,
            properties: { os: "linux", browser: "arc-discord-relay", device: "arc-discord-relay" },
          },
        });
      }
      return;
    }
    if (op === 11) {
      this.ack = true;
      return;
    }
    if (op === 1) {
      this.heartbeat();
      return;
    }
    if (op === 7) {
      this.reconnect(true);
      return;
    }
    if (op === 9) {
      if (!d) this.sessionId = null;
      this.reconnect(false, 1000 + Math.floor(Math.random() * 4000));
      return;
    }
    if (op === 0 && t === "READY") {
      this.sessionId = d?.session_id ?? null;
      this.resumeUrl = d?.resume_gateway_url ?? null;
      console.info("Discord relay: gateway ready.");
      return;
    }
    if (op === 0 && t === "MESSAGE_CREATE") {
      void this.onMessage(d).catch((error) => console.warn(`Discord relay: message handler failed: ${error.message}`));
      return;
    }
    if (op === 0 && t === "INTERACTION_CREATE") {
      void this.onInteraction(d).catch((error) => console.warn(`Discord relay: interaction handler failed: ${error.message}`));
      return;
    }
    if (op === 0 && t === "CHANNEL_CREATE" && this.onChannelCreate) {
      void this.onChannelCreate(d).catch((error) => console.warn(`Discord relay: channel create handler failed: ${error.message}`));
      return;
    }
    if (op === 0 && t === "CHANNEL_UPDATE" && this.onChannelUpdate) {
      void this.onChannelUpdate(d).catch((error) => console.warn(`Discord relay: channel update handler failed: ${error.message}`));
      return;
    }
    if (op === 0 && t === "CHANNEL_DELETE" && this.onChannelDelete) {
      void this.onChannelDelete(d).catch((error) => console.warn(`Discord relay: channel delete handler failed: ${error.message}`));
    }
  }

  reconnect(resume, delay = 500 + Math.floor(Math.random() * 1500)) {
    if (this.closed || this.fatal) return;
    if (!resume) {
      this.sessionId = null;
      this.resumeUrl = null;
      this.seq = null;
    }
    this.clearHeartbeat();
    const old = this.ws;
    this.ws = null;
    try {
      old?.close(4000, "reconnect");
    } catch {
      // ignore
    }
    if (this.reconnectTimer) clearTimeout(this.reconnectTimer);
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      this.connect();
    }, delay);
    this.reconnectTimer.unref?.();
  }

  handleClose(code) {
    if (this.closed || this.fatal) return;
    if (code === 4004) {
      this.fatal = true;
      console.error("Discord relay: gateway authentication failed. Check DISCORD_BOT_TOKEN.");
      return;
    }
    if (code >= 4010 && code <= 4014) {
      this.fatal = true;
      console.error(`Discord relay: gateway closed (${code}). Check intents and gateway version.`);
      return;
    }
    const clearSession = code === 4007 || code === 4009;
    this.reconnect(!clearSession);
  }

  stop() {
    this.closed = true;
    this.clearHeartbeat();
    if (this.reconnectTimer) clearTimeout(this.reconnectTimer);
    this.reconnectTimer = null;
    try {
      this.ws?.close(1000, "shutdown");
    } catch {
      // ignore
    }
    this.ws = null;
  }
}

async function main() {
  const token = (process.env.DISCORD_BOT_TOKEN ?? "").trim();
  const dryRun = process.env.DRY_RUN === "1";
  if (!token && !dryRun) {
    console.error("DISCORD_BOT_TOKEN is required. Set DRY_RUN=1 to run the HTTP relay without Discord.");
    process.exit(1);
  }
  const port = Number(process.env.PORT ?? 8787);
  const host = process.env.HOST ?? "127.0.0.1";
  const dataFile = process.env.DATA_FILE?.trim() || null;
  const store = new PairingStore({ dataFile });
  let api = null;
  let applicationId = process.env.DISCORD_APPLICATION_ID?.trim() || null;
  if (!dryRun) {
    api = createDiscordApi(token);
    try {
      const application = await api.getApplication();
      applicationId = String(application.id);
      await api.putCommands(applicationId, DISCORD_COMMANDS);
    } catch (error) {
      console.error(`Discord relay: Discord setup failed: ${error.message}`);
      process.exit(1);
    }
  }
  const inviteUrl = applicationId
    ? `https://discord.com/oauth2/authorize?client_id=${applicationId}&permissions=76816&integration_type=0&scope=bot+applications.commands`
    : "";
  const discord = api ?? {
    sendMessage: async () => {
      throw new Error("Discord is disabled in DRY_RUN mode.");
    },
    respondInteraction: async () => {},
    listGuilds: async () => [],
    listChannels: async () => [],
    createChannel: async () => {
      throw new Error("Discord is disabled in DRY_RUN mode.");
    },
    modifyChannel: async () => {
      throw new Error("Discord is disabled in DRY_RUN mode.");
    },
    deleteChannel: async () => {
      throw new Error("Discord is disabled in DRY_RUN mode.");
    },
  };
  const relay = createRelayApp({ store, discord, inviteUrl });
  const server = createServer((req, res) => {
    void (async () => {
      try {
        await relay.handleHttp(req, res);
      } catch (error) {
        console.warn(`Discord relay: request failed: ${error.message}`);
        if (!res.headersSent) {
          res.writeHead(500, { "content-type": "application/json" });
          res.end(JSON.stringify({ error: "Internal relay error." }));
        } else {
          res.end();
        }
      }
    })();
  });
  let gateway = null;
  if (api) {
    gateway = new DiscordGateway({
      token,
      api,
      onMessage: relay.handleMessageCreate,
      onInteraction: relay.handleInteraction,
      onChannelCreate: relay.handleChannelCreate,
      onChannelUpdate: relay.handleChannelUpdate,
      onChannelDelete: relay.handleChannelDelete,
    });
    await gateway.start();
  }
  server.listen(port, host, () => {
    console.info(`Discord relay listening on http://${host}:${port}${dryRun ? " (dry run)" : ""}`);
    if (inviteUrl) console.info("Discord relay ready to invite the bot to a server.");
  });
  const shutdown = () => {
    gateway?.stop();
    server.close(() => process.exit(0));
  };
  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  await main();
}
