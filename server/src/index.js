import path from 'node:path';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import express from 'express';
import cors from 'cors';
import QRCode from 'qrcode';
import { config } from './config.js';
import { state, log } from './state.js';
import { startBot, requestPairing, logoutBot } from './bot.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const app = express();
app.use(cors());
app.use(express.json());

/* ───────────── optional password protection for the dashboard ───────────── */
app.get('/api/auth-required', (_req, res) => res.json({ required: Boolean(config.adminPassword) }));

app.use('/api', (req, res, next) => {
  if (!config.adminPassword || req.path === '/auth-required') return next();
  if (req.get('x-admin-password') === config.adminPassword) return next();
  res.status(401).json({ error: 'Unauthorized' });
});

/* ─────────────────────────────── API ─────────────────────────────── */
app.get('/api/status', async (_req, res) => {
  const qr = state.qr ? await QRCode.toDataURL(state.qr, { margin: 1, width: 320 }) : null;
  res.json({
    status: state.status,
    qr,
    phone: state.phone,
    name: state.name,
    botName: config.botName,
    prefix: config.prefix,
    ownerOnly: config.ownerOnly,
    uptime: Date.now() - state.startedAt,
    connectedAt: state.connectedAt,
    stats: state.stats,
    logs: state.logs.slice(-25).reverse(),
  });
});

app.post('/api/pairing-code', async (req, res) => {
  try {
    const code = await requestPairing(req.body?.phone);
    log('info', 'Pairing code generated');
    res.json({ code });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

app.post('/api/logout', async (_req, res) => {
  await logoutBot();
  res.json({ ok: true });
});

/* ─────────── serve the built React app in production ─────────── */
const dist = path.resolve(__dirname, '../../client/dist');
if (existsSync(dist)) {
  app.use(express.static(dist));
  app.get(/^\/(?!api).*/, (_req, res) => res.sendFile(path.join(dist, 'index.html')));
}

app.listen(config.port, () => {
  log('info', `Server listening on http://localhost:${config.port}`);
  startBot();
});

process.on('unhandledRejection', (e) => log('error', `Unhandled rejection: ${e?.message || e}`));
process.on('uncaughtException', (e) => log('error', `Uncaught exception: ${e?.message || e}`));
