# Discord relay

Small Node 22 service that bridges Arc's bundled Discord plugin to a Discord bot. It uses only Node built-ins: HTTP, server-sent events, `fetch`, and the global `WebSocket` client.

## Discord application setup

The operator creates one Discord application; users never open the Discord Developer Portal.

1. Create an application and bot in the Discord Developer Portal.
2. Enable **Message Content Intent** under Bot settings.
3. Enable **Guild Install** under Installation Contexts. Include the `bot` and `applications.commands` scopes. The relay invite URL adds the bot to a server (`integration_type=0`) with `Manage Channels`, `Manage Messages`, `Read Message History`, `Send Messages`, and `View Channels` permissions. Server channels are the only chat surface; direct messages to the bot are not used. The relay registers `/pair`, `/new`, `/status`, `/stop`, `/unpair`, and `/clear` for server channels.
4. Copy the bot token into `DISCORD_BOT_TOKEN`.
5. For server channel sync, the bot also needs **Message Content Intent** and the `GUILDS` and `GUILD_MESSAGES` gateway intents (the relay requests these).

The relay logs no bot tokens, pairing tokens, or message bodies.

## Environment

| Variable | Default | Purpose |
| --- | --- | --- |
| `DISCORD_BOT_TOKEN` | required unless `DRY_RUN=1` | Discord bot token |
| `DISCORD_APPLICATION_ID` | fetched from Discord | Optional application id override for invite URL |
| `PORT` | `8787` | HTTP listen port |
| `HOST` | `127.0.0.1` | HTTP listen host; use `0.0.0.0` behind a reverse proxy |
| `DATA_FILE` | none | JSON file that persists pairings and server channel links; only hashed tokens are stored |
| `DRY_RUN` | unset | Set to `1` to serve HTTP endpoints without Discord |

Run:

```sh
DISCORD_BOT_TOKEN=... DATA_FILE=./data/relay.json node services/discord-relay/server.mjs
```

Put the relay behind an HTTPS reverse proxy in production. The Arc plugin defaults to `http://127.0.0.1:8787` and accepts a configurable relay URL. Plain HTTP is only for localhost.

The Arc plugin's setup screen can run this relay on the same computer when Node.js 22 or newer is installed. It asks for the bot token, starts the relay with `PORT`, `HOST`, and a plugin-folder `DATA_FILE`, then offers the bot invite link and pairing code. The Developer Portal steps for creating the bot and copying its token stay manual.

## Endpoints

- `POST /pair/start` returns a one-time pairing code and plugin token.
- `GET /events?token=...` streams server-sent events to the plugin.
- `POST /send` sends a message or approval into a linked server channel from the plugin.
- `POST /respond` returns the plugin's answer to a Discord command or button request.
- `POST /unpair` clears a pairing.
- `GET /guilds` lists Discord servers the bot is in.
- `POST /sync/enable` enables server sync for a selected server and creates or finds the `Arc Chats` category.
- `POST /sync/channel` creates, reuses, or links a server text channel to an Arc chat, syncs its name, and removes unlinked duplicate channels in the managed category when cleanup is requested.
- `POST /sync/delete` deletes a linked server channel when its Arc chat is deleted.
- `GET /health` reports relay liveness.

Pairing codes expire after 10 minutes. Each Discord account has at most one active pairing; pairing again replaces the old one. When Arc is offline, the relay replies once with a notice and never queues messages.

## Flows

- Pairing: plugin calls `POST /pair/start`; the user runs `/pair code:CODE` in any text channel in the Discord server with the bot; the relay binds the Discord user, channel, and server to the hashed plugin token. The plugin then enables server sync and creates the `Arc Chats` category.
- Messages: messages in mapped server channels from the paired user stream to the plugin as `message` events. The plugin routes replies by channel link and mirrors finished agent runs back through `POST /send` in 2000-character chunks. Direct messages are ignored.
- Commands: `/new`, `/status`, and `/stop` become plugin requests with a two-second timeout. `/pair`, `/unpair`, and `/clear` are handled by the relay. `/new` works in any channel in the linked server; other chat commands work in mapped channels. `/clear` in a mapped server channel deletes all messages there and resets message links without changing Arc chats.
- Approvals: the plugin sends `type: "approval"` messages with Allow once and Reject buttons. Button clicks return to the plugin as `approval` events; the relay updates the original message after the plugin responds.
- Server channel sync: each Arc chat maps to one text channel in the bot-managed `Arc Chats` category. Messages in a mapped channel route to its chat; assistant replies, approvals, desktop messages, renames, new chats, and deletions sync both ways. Only the paired Discord user can drive mapped channels. Deleting a mapped Discord channel deletes its Arc chat. Channel links and sync settings persist in `DATA_FILE`. `/clear` in a mapped server channel deletes all messages in that channel because the bot has `Manage Messages`; the Arc chat stays unchanged.

## Tests

Helper tests live beside the service and run with the repository's Vitest command:

```sh
npx vitest run services/discord-relay/server.test.mjs
```
