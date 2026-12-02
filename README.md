# 🔊 WhatsApp Sound Sticker Bot

WhatsApp bot that turns a video into a **sound sticker** (animated sticker + audio), built on
[alkhrzmy/wa-sound-sticker](https://github.com/alkhrzmy/wa-sound-sticker) + Baileys 7.

- **Frontend:** React + Vite + Tailwind CSS (dashboard: QR / pairing code, status, stats, logs)
- **Backend:** Express.js + Baileys (the bot itself)

## Commands

| Command | What it does |
| --- | --- |
| `.as` | Reply to a **video** with `.as` → bot sends back a sound sticker |
| `.as <TikTok URL>` | Download a TikTok video and turn it into a sound sticker |
| `.as 5` | Same, but only the first 5 seconds (max 10) |
| `.as contain` | Same, but don't crop to square |
| `.alive` | Shows that the bot is running (uptime, memory, stats) |
| `.guide` | Shows instructions for sound stickers and sticker packs |
| `.save` | Reply to a sticker as the bot owner to add it to the shared pending set |
| `.makepack` | Publish the 15 saved stickers as the next numbered pack (bot owner only) |
| `.stickerpack` | Show available packs; reply to the menu with a pack number to send it |
| `.deletepack <number>` | Delete a numbered pack (bot owner only; requires confirmation) |
| `.public on` | Allows anyone to use bot commands (owner-only command) |
| `.public off` | Restricts bot commands to the linked account (owner-only command) |

You can also send a video with `.as` as its caption.

## Requirements

- Node.js **20+**
- **ffmpeg** and **ffprobe** on your `PATH`
  - Ubuntu/Debian: `sudo apt install ffmpeg`
  - macOS: `brew install ffmpeg`
  - Windows: `winget install ffmpeg`
- **yt-dlp**, **curl-cffi**, and **NudeNet** (required for TikTok links and local video moderation):
  `python -m pip install -r server/requirements.txt`
- Git (the sticker library is installed straight from GitHub)

## Setup

```bash
npm run install:all          # installs server + client
cp server/.env.example server/.env   # edit if you want (name, prefix, password…)
```

### Development (hot reload)

```bash
npm run dev:server   # terminal 1 → http://localhost:3001
npm run dev:client   # terminal 2 → http://localhost:5173  (open this)
```

### Production (single server)

```bash
npm start            # builds the React app, then Express serves everything on :3001
```

Open the dashboard, then link WhatsApp using **either**:

1. **QR code** → WhatsApp → Linked devices → Link a device → scan, or
2. **Pairing code** → enter your number (e.g. `94771234567`) → WhatsApp → Linked devices →
   Link a device → *Link with phone number instead* → type the 8-character code.

The session is saved in `server/auth/` so you only link once.

## Config (`server/.env`)

| Variable | Default | Notes |
| --- | --- | --- |
| `PORT` | `3001` | |
| `BOT_NAME` | `Sound Sticker Bot` | Shown in `.alive` and dashboard |
| `BOT_PREFIX` | `.` | Command prefix |
| `STICKER_PACK_NAME` / `STICKER_PUBLISHER` | | Sticker metadata |
| `OWNER_ONLY` | `false` | `true` → only your own number can use commands |
| `MAX_DURATION_SEC` | `10` | WhatsApp sound-sticker cap is 10 s |
| `MAX_VIDEO_MB` | `25` | Rejects bigger input videos |
| `ADMIN_PASSWORD` | *(empty)* | **Set this if the dashboard is reachable from the internet** |

## Notes

- Sound stickers only play audio on WhatsApp clients where Meta has rolled the feature out;
  other clients may show a silent sticker.
- Videos without an audio track are rejected with an error instead of sending a silent sticker.
- The bot fetches the live WhatsApp Web client version when connecting; if that lookup is
  unavailable, it falls back to the version provided by Baileys.
- Timestamped bot activity is appended to `server/logs/activity.log`, including commands,
  successful sticker sends, and errors.
- Videos are screened locally for explicit nudity before sticker creation. This classifier can
  produce false positives and may miss explicit content; it is not a complete porn filter.
- Sticker packs are sent as 15 individual stickers, with a 2-second pause between stickers
  and only one pack sent at a time across the bot. Each user can request one pack per chat
  every 60 seconds.
- Full WhatsApp history sync is disabled when the bot connects. Sticker packs are loaded and
  sent only when requested.
- Deleting a pack requires a follow-up `.deletepack confirm <number>` within 30 seconds;
  other pack numbers and pending stickers are left unchanged.
- Use a spare number if you can — unofficial WhatsApp clients can get a number restricted.
- `server/auth/` contains your WhatsApp login. Never commit or share it.

## Project layout

```
server/   Express + Baileys bot
  src/index.js      API + static hosting
  src/bot.js        WhatsApp connection, pairing, message routing
  src/commands.js   .as and .alive
client/   React + Vite + Tailwind dashboard
```
