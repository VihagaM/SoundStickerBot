# WhatsApp Bot + Dashboard

Express + Baileys backend, React/Vite/Tailwind dashboard, real-time sync over Socket.io.

## Structure
```
whatsapp-bot-dashboard/
├── backend/
│   ├── package.json
│   ├── .env.example
│   └── src/
│       ├── index.js            # Express + Socket.io server, REST API, auth
│       ├── config.js           # .env parsing
│       ├── logger.js           # log ring-buffer, text file, and dashboard stream
│       ├── whatsapp.js         # Baileys connection, session, reconnect logic
│       ├── commandHandler.js   # prefix parsing, permission checks, routing
│       ├── commands/
│       │   ├── index.js        # command registry (name + aliases)
│       │   ├── general.js      # menu ping info owner alive id runtime
│       │   ├── music.js        # song lyrics and YouTube-to-MP3 conversion
│       │   ├── group.js        # kick add promote demote mute unmute tagall
│       │   └── utility.js      # weather calc joke quote reveal
│       └── utils/
│           ├── helpers.js
│           └── calculator.js   # eval-free math parser
└── frontend/
    ├── package.json  vite.config.js  tailwind.config.js  postcss.config.js
    ├── index.html  .env.example
    └── src/
        ├── main.jsx  App.jsx  index.css
        ├── hooks/useBotSocket.js
        └── components/ Login StatusCard QRCard Controls StatsCards LogsTerminal
```

## Setup
Requirements: Node.js 20+ and git (Baileys pulls a dependency from GitHub).

```bash
# 1. Backend
cd backend
npm install
cp .env.example .env      # then edit it (token, owner number, ...)
npm run dev               # or: npm start

# 2. Frontend (new terminal)
cd frontend
npm install
cp .env.example .env
npm run dev               # http://localhost:5173
```

Open the dashboard, enter your `DASHBOARD_TOKEN`, scan the QR code with
WhatsApp › Settings › Linked devices. The session is stored in `backend/auth_session/`
so later restarts reconnect without a QR.
Backend logs are appended to `backend/logs.txt` while the server is running.

### Single-process production run
```bash
cd frontend && npm run build        # leave VITE_API_URL empty in .env first
cd ../backend && npm start          # serves the dashboard at http://localhost:3001
```
Put it behind HTTPS (e.g. a reverse proxy) before exposing it to the internet.

## Notes
- Back up / never share `backend/auth_session/` — it grants access to the linked account.
- `.reveal` works only when the quoted view-once media is still downloadable.
- `.song` returns YouTube search details (title, duration, link, thumbnail); it does not download audio.
- `.yttomp3 <YouTube URL>` sends the video's audio as an MP3. Videos must be public and no longer than 15 minutes; the resulting audio must fit WhatsApp's 16 MB limit.
