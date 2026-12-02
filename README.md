# Sound Sticker Bot

<div align="center">

![Node.js](https://img.shields.io/badge/Node.js-20+-339933?style=for-the-badge&logo=nodedotjs&logoColor=white)
![React](https://img.shields.io/badge/React-19-61DAFB?style=for-the-badge&logo=react&logoColor=0b0f0e)
![WhatsApp](https://img.shields.io/badge/WhatsApp-Baileys-25D366?style=for-the-badge&logo=whatsapp&logoColor=white)
![License](https://img.shields.io/badge/License-MIT-blue?style=for-the-badge)

**Turn videos and TikTok links into expressive WhatsApp sound stickers.**

An unofficial WhatsApp bot with a clean React dashboard, QR and pairing-code login,
live connection status, command usage, and sticker pack support.

</div>

---

## Why Sound Sticker Bot?

- Convert a local or replied-to video into a WhatsApp sound sticker
- Download and convert TikTok videos directly from a link
- Trim stickers to 5 seconds or keep the original duration up to 10 seconds
- Preserve the full frame or crop to WhatsApp's square format
- Create and share collections of 15 custom stickers
- Link WhatsApp through QR or an eight-character pairing code
- Monitor connection state, uptime, activity logs, and usage stats
- Protect a public dashboard with an admin password

## Features

| | |
| --- | --- |
| **Modern dashboard** | React 19, Vite, and Tailwind CSS |
| **WhatsApp connection** | Baileys 7 with persistent sessions |
| **Flexible linking** | QR code or phone-number pairing |
| **Video processing** | FFmpeg and FFprobe powered conversion |
| **TikTok support** | `yt-dlp` and `curl-cffi` integration |
| **Sticker packs** | Save, publish, browse, send, and delete packs |
| **Local moderation** | NudeNet-based nudity screening |
| **Activity tracking** | Timestamped logs and in-dashboard statistics |

## Commands

| Command | Description |
| --- | --- |
| `.as` | Reply to a video to create a sound sticker |
| `.as <TikTok URL>` | Download a TikTok video and create a sticker |
| `.as 5` | Use at most the first 5 seconds |
| `.as contain` | Keep the full frame instead of cropping |
| `.alive` | Show uptime, memory, and bot statistics |
| `.guide` | Show sticker creation and pack instructions |
| `.save` | Save a replied-to sticker to the pending pack |
| `.makepack` | Publish 15 pending stickers as a new pack |
| `.stickerpack` | List available sticker packs |
| `.deletepack <number>` | Delete a sticker pack |
| `.public on` | Allow commands from anyone |
| `.public off` | Restrict commands to the linked account |

You can also send a video with `.as` in the caption.

> Replace `.` with the prefix configured by `BOT_PREFIX`.

## Quick Start

### Prerequisites

- Node.js 20 or newer
- Git
- FFmpeg and FFprobe
- Python 3
- yt-dlp, curl-cffi, and NudeNet for TikTok downloads and local moderation

Install FFmpeg:

```bash
# Ubuntu / Debian
sudo apt install ffmpeg

# macOS
brew install ffmpeg

# Windows
winget install ffmpeg
```

### Installation

```bash
git clone https://github.com/VihagaM/SoundStickerBot.git
cd SoundStickerBot

npm run install:all
python -m pip install -r server/requirements.txt

cp server/.env.example server/.env
```

On Windows PowerShell, copy the environment file with:

```powershell
Copy-Item server\.env.example server\.env
```

## Run the Bot

### Development

Open two terminals from the project root:

```bash
# Terminal 1
npm run dev:server

# Terminal 2
npm run dev:client
```

Visit `http://localhost:5173`. The Express API runs on port `3001`.

### Production

```bash
npm start
```

This builds the React dashboard and starts Express on `http://localhost:3001`.
In production, the Express server serves both the API and the built dashboard.

## Link WhatsApp

Open the dashboard and choose either linking method:

### QR code

1. Open WhatsApp on your phone.
2. Go to **Linked devices**.
3. Tap **Link a device**.
4. Scan the QR code shown in the dashboard.

### Pairing code

1. Enter your phone number with its country code and without `+`.
2. Request the pairing code.
3. In WhatsApp, open **Linked devices**.
4. Tap **Link a device** and choose **Link with phone number instead**.
5. Enter the eight-character code.

The session is stored in `server/auth/`. A linked session usually does not need to be scanned again.

## Configuration

Copy `server/.env.example` to `server/.env` and adjust the values:

| Variable | Default | Description |
| --- | --- | --- |
| `PORT` | `3001` | Express server port |
| `BOT_NAME` | `Sound Sticker Bot` | Name shown in the dashboard and `.alive` |
| `BOT_PREFIX` | `.` | Prefix for WhatsApp commands |
| `STICKER_PACK_NAME` | `Sound Stickers` | Default sticker pack name |
| `STICKER_PUBLISHER` | `SoundStickerBot` | Sticker pack publisher metadata |
| `OWNER_ONLY` | `false` | Allow only the linked account to use commands |
| `MAX_DURATION_SEC` | `10` | Maximum sticker duration |
| `MAX_VIDEO_MB` | `25` | Maximum source video size |
| `ADMIN_PASSWORD` | empty | Password required for dashboard access |

Set `ADMIN_PASSWORD` before exposing the dashboard to a network or the internet.

## Project Structure

```text
SoundStickerBot/
├── client/
│   ├── src/
│   │   ├── App.jsx          # Dashboard interface
│   │   ├── api.js           # Dashboard API client
│   │   └── index.css        # Tailwind theme
│   └── vite.config.js
├── server/
│   ├── src/
│   │   ├── index.js         # API and static hosting
│   │   ├── bot.js           # WhatsApp connection and routing
│   │   ├── commands.js      # Command handlers
│   │   ├── config.js        # Environment configuration
│   │   ├── queue.js         # Sticker delivery queue
│   │   └── sticker-packs.js # Sticker pack management
│   ├── auth/                # Persistent WhatsApp session
│   └── sticker-packs/       # Saved sticker collections
├── package.json
└── README.md
```

## Important Notes

- Sound stickers require a WhatsApp client and region where animated stickers with audio are supported.
- A source video must contain an audio track.
- TikTok downloads depend on third-party download behavior and may fail if a platform changes.
- NudeNet moderation runs locally, but it is not a complete or guaranteed content filter.
- Sticker packs are sent as 15 individual stickers with pauses between deliveries.
- One pack may be sent at a time, and each chat is limited to one pack request per 60 seconds.
- Deleting a pack requires a follow-up confirmation within 30 seconds.
- Use a spare WhatsApp number. Unofficial WhatsApp integrations can be restricted or banned.

## Security

Never commit or share:

- `server/auth/`
- `server/.env`
- WhatsApp session credentials
- Your `ADMIN_PASSWORD`

Keep the dashboard behind HTTPS and authentication when it is accessible outside your local network.

## Contributing

Contributions are welcome.

1. Fork the repository
2. Create a feature branch
3. Make your changes
4. Run a focused build or test
5. Open a pull request

## License

Licensed under the [MIT License](LICENSE).

---

<div align="center">

Made by [Vihaga Manodya](https://github.com/VihagaM)

</div>
