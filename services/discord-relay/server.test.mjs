import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  DISCORD_COMMANDS,
  PairingStore,
  StreamHub,
  buildApprovalComponents,
  chunkText,
  channelNameFromTitle,
  chatTitleFromChannelName,
  formatPairCode,
  findDuplicateChannels,
  findReusableChannel,
  hashToken,
  normalizePairCode,
  parseBearerToken,
  purgeBotMessages,
} from "./server.mjs";

describe("Discord relay helpers", () => {
  it("chunks at 2000 characters without breaking words when possible", () => {
    const text = `${"a ".repeat(1200)}\n${"b ".repeat(1200)}`;
    const chunks = chunkText(text);
    expect(chunks.length).toBeGreaterThan(1);
    for (const chunk of chunks) {
      expect(chunk.length).toBeLessThanOrEqual(2000);
      expect(chunk.length).toBeGreaterThan(0);
    }
  });

  it("formats and normalizes pairing codes", () => {
    expect(formatPairCode("abcd efgh")).toBe("ABCD-EFGH");
    expect(normalizePairCode("ABCD-EFGH")).toBe("ABCDEFGH");
  });

  it("builds Discord channel names and titles", () => {
    expect(channelNameFromTitle("Release checklist!")).toBe("release-checklist");
    expect(channelNameFromTitle("   ")).toBe("arc-chat");
    expect(channelNameFromTitle("A".repeat(200)).length).toBe(100);
    expect(chatTitleFromChannelName("release-checklist")).toBe("Release checklist");
    expect(chatTitleFromChannelName("---")).toBe("Discord chat");
  });

  it("parses bearer authorization", () => {
    expect(parseBearerToken("Bearer abc123")).toBe("abc123");
    expect(parseBearerToken("bearer  token ")).toBe("token");
    expect(parseBearerToken("Basic abc")).toBe(null);
    expect(parseBearerToken(undefined)).toBe(null);
  });

  it("builds approval components", () => {
    const buttons = buildApprovalComponents("approval-1")[0].components;
    expect(buttons.map((button) => button.custom_id)).toEqual(["arc:a:approval-1", "arc:r:approval-1"]);
    expect(buttons.map((button) => button.label)).toEqual(["Allow once", "Reject"]);
  });

  it("finds reusable and duplicate managed channels", () => {
    const channels = [
      { id: "cat", type: 4, name: "Arc Chats", parent_id: null },
      { id: "c1", type: 0, name: "release-checklist", parent_id: "cat" },
      { id: "c2", type: 0, name: "release-checklist", parent_id: "cat" },
      { id: "c3", type: 0, name: "release-checklist", parent_id: "other" },
      { id: "c4", type: 0, name: "other-chat", parent_id: "cat" },
    ];
    const linked = new Set(["c1"]);
    expect(findReusableChannel(channels, { categoryId: "cat", name: "release-checklist", linkedIds: linked })?.id).toBe("c2");
    expect(findDuplicateChannels(channels, { categoryId: "cat", name: "release-checklist", channelId: "c1", linkedIds: linked }).map((c) => c.id)).toEqual(["c2"]);
  });

  it("purges only bot messages across pages", async () => {
    const firstPage = Array.from({ length: 100 }, (_, index) => ({
      id: String(200 - index),
      author: { id: index === 0 ? "bot" : "user" },
    }));
    const batches = [firstPage, [{ id: "1", author: { id: "bot" } }]];
    const deleted = [];
    const pages = [];
    const count = await purgeBotMessages({
      channelId: "dm",
      botUserId: "bot",
      getChannelMessages: async (channelId, options) => {
        pages.push([channelId, options.before]);
        return batches.shift();
      },
      deleteMessage: async (channelId, messageId) => {
        deleted.push([channelId, messageId]);
      },
    });
    expect(count).toBe(2);
    expect(deleted).toEqual([["dm", "200"], ["dm", "1"]]);
    expect(pages).toEqual([["dm", null], ["dm", "101"]]);
  });

  it("purges all messages when includeAll is enabled", async () => {
    const deleted = [];
    const count = await purgeBotMessages({
      channelId: "guild",
      botUserId: "bot",
      includeAll: true,
      getChannelMessages: async () => [
        { id: "3", author: { id: "user" } },
        { id: "2", author: { id: "bot" } },
      ],
      deleteMessage: async (channelId, messageId) => {
        deleted.push([channelId, messageId]);
      },
    });
    expect(count).toBe(2);
    expect(deleted).toEqual([["guild", "3"], ["guild", "2"]]);
  });

  it("registers commands for Discord server channels", () => {
    const names = DISCORD_COMMANDS.map((command) => command.name);
    expect(names).toEqual(["pair", "new", "status", "stop", "unpair", "clear"]);
    for (const command of DISCORD_COMMANDS) {
      expect(command.contexts).toEqual([0]);
      expect(command.integration_types).toEqual([0]);
    }
  });
});

describe("PairingStore", () => {
  it("pairs with a valid unexpired code and expires old pending codes", () => {
    let now = 1000;
    const store = new PairingStore({ now: () => now, pendingTtlMs: 100 });
    const pending = store.startPending();
    expect(store.getStatus(pending.token)).toMatchObject({ paired: false, pending: true, code: pending.code });
    expect(store.pairWithCode("NOPE-NOPE", { id: "u1", username: "alice", channelId: "dm" })).toBe(null);
    const paired = store.pairWithCode(pending.code.toLowerCase(), { id: "u1", username: "alice", channelId: "ch", guildId: "g1" });
    expect(paired.record).toMatchObject({ userId: "u1", username: "alice", channelId: "ch", guildId: "g1" });
    expect(store.getStatus(pending.token)).toMatchObject({ paired: true, user: { id: "u1", username: "alice" } });
    expect(store.getByDiscordUser("u1").channelId).toBe("ch");

    const second = store.startPending();
    now += 200;
    expect(store.getStatus(second.token)).toEqual({ paired: false, pending: false, expired: true });
    expect(store.pairWithCode(second.code, { id: "u2", username: "bob", channelId: "dm2" })).toBe(null);
  });

  it("replaces an existing pairing for the same Discord user", () => {
    const store = new PairingStore({ now: () => 5000 });
    const first = store.startPending();
    store.pairWithCode(first.code, { id: "u1", username: "alice", channelId: "dm" });
    const second = store.startPending();
    const result = store.pairWithCode(second.code, { id: "u1", username: "alice", channelId: "dm" });
    expect(result.replaced).toEqual([hashToken(first.token)]);
    expect(store.getStatus(first.token).paired).toBe(false);
    expect(store.getByDiscordUser("u1").tokenHash).toBe(hashToken(second.token));
  });

  it("unpairs by token and Discord user", () => {
    const store = new PairingStore({ now: () => 5000 });
    const first = store.startPending();
    store.pairWithCode(first.code, { id: "u1", username: "alice", channelId: "dm" });
    expect(store.unpairByToken(first.token)?.userId).toBe("u1");
    expect(store.getByDiscordUser("u1")).toBe(null);
    const second = store.startPending();
    store.pairWithCode(second.code, { id: "u2", username: "bob", channelId: "dm" });
    expect(store.unpairByDiscordUser("u2")).toHaveLength(1);
    expect(store.getStatus(second.token).paired).toBe(false);
  });

  it("persists hashed tokens only and reloads pairings", () => {
    const directory = mkdtempSync(join(tmpdir(), "arc-discord-relay-"));
    const dataFile = join(directory, "pairings.json");
    try {
      const store = new PairingStore({ dataFile, now: () => 9000 });
      const pending = store.startPending();
      store.pairWithCode(pending.code, { id: "u1", username: "alice", channelId: "dm" });
      store.setSync(hashToken(pending.token), { guildId: "g1", categoryId: "cat1" });
      store.linkChannel(hashToken(pending.token), {
        channelId: "ch1",
        threadId: "th1",
        guildId: "g1",
        title: "Release checklist",
        channelName: "release-checklist",
      });
      const raw = readFileSync(dataFile, "utf8");
      expect(raw).not.toContain(pending.token);
      expect(raw).toContain(hashToken(pending.token));
      const loaded = new PairingStore({ dataFile, now: () => 9500 });
      expect(loaded.getStatus(pending.token)).toMatchObject({ paired: true, user: { id: "u1" } });
      expect(loaded.getLinkByThread(hashToken(pending.token), "th1")).toMatchObject({
        channelId: "ch1",
        title: "Release checklist",
      });
      expect(loaded.getByDiscordUser("u1")).toMatchObject({ guildId: "g1", categoryId: "cat1" });
    } finally {
      rmSync(directory, { recursive: true, force: true });
    }
  });

  it("replaces same-user pairings and unlinks channels on unpair", () => {
    const store = new PairingStore({ now: () => 5000 });
    const pending = store.startPending();
    const paired = store.pairWithCode(pending.code, { id: "u1", username: "alice", channelId: "dm" });
    store.linkChannel(paired.record.tokenHash, {
      channelId: "ch1",
      threadId: "th1",
      guildId: "g1",
      title: "Chat",
      channelName: "chat",
    });
    expect(store.listChannelLinks(paired.record.tokenHash)).toHaveLength(1);
    store.unpairByToken(pending.token);
    expect(store.getChannelLink("ch1")).toBe(null);
  });
});

describe("StreamHub", () => {
  it("broadcasts events and resolves plugin responses", async () => {
    const hub = new StreamHub();
    const frames = [];
    const stream = { res: { write: (frame) => frames.push(frame) }, close: () => {} };
    hub.add("hash", stream);
    expect(hub.has("hash")).toBe(true);
    const pending = hub.request("hash", { type: "command", command: "status" }, 500);
    expect(frames.join("")).toContain('"type":"command"');
    const requestId = JSON.parse(frames[0].trim().slice("data: ".length)).requestId;
    expect(hub.resolve("other-hash", requestId, { ok: false })).toBe(false);
    expect(hub.resolve("hash", requestId, { ok: true, text: "ok" })).toBe(true);
    await expect(pending).resolves.toEqual({ ok: true, text: "ok" });
  });

  it("times out and reports offline when no stream is connected", async () => {
    const hub = new StreamHub();
    await expect(hub.request("missing", { type: "command" }, 50)).resolves.toBe(null);
    const stream = { res: { write: () => {} }, close: () => {} };
    hub.add("hash", stream);
    await expect(hub.request("hash", { type: "command" }, 20)).resolves.toBe(null);
  });
});
