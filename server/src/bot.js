import { promises as fs } from 'node:fs';
import pino from 'pino';
import makeWASocket, {
  useMultiFileAuthState,
  DisconnectReason,
  fetchLatestWaWebVersion,
  fetchLatestBaileysVersion,
  Browsers,
  proto,
} from '@whiskeysockets/baileys';
import { installSoundStickerCodec } from 'wa-sound-sticker';
import { config } from './config.js';
import { state, log } from './state.js';
import { commands, getText } from './commands.js';
import { handleStickerPackSelection } from './sticker-packs.js';

// Required once so Baileys can encode/decode sound-sticker messages (protobuf field 134)
installSoundStickerCodec(proto);

const logger = pino({ level: 'silent' });
let sock = null;
let starting = false;
let reconnectTimer = null;

const jidNumber = (jid = '') => jid.split('@')[0].split(':')[0];

export async function startBot() {
  if (starting) return;
  starting = true;
  clearTimeout(reconnectTimer);

  try {
    const { state: auth, saveCreds } = await useMultiFileAuthState(config.authDir);
    const liveVersion = await fetchLatestWaWebVersion();
    let version = liveVersion.version;
    if (liveVersion.isLatest) {
      log('info', `Using live WhatsApp Web version ${version.join('.')}`);
    } else {
      log('warn', `Could not fetch live WhatsApp Web version${liveVersion.error?.message ? `: ${liveVersion.error.message}` : ''} — falling back to Baileys' version`);
      const baileysVersion = await fetchLatestBaileysVersion();
      version = baileysVersion.version;
      log('warn', `Using Baileys WhatsApp Web version ${version.join('.')}${baileysVersion.isLatest ? '' : ' (bundled fallback)'}`);
    }

    state.status = 'connecting';
    state.qr = null;

    sock = makeWASocket({
      version,
      auth: auth,
      logger,
      browser: Browsers.ubuntu('Chrome'),
      markOnlineOnConnect: false,
      syncFullHistory: false,
      generateHighQualityLinkPreview: false,
    });

    sock.ev.on('creds.update', saveCreds);

    sock.ev.on('connection.update', async ({ connection, lastDisconnect, qr }) => {
      if (qr) {
        state.status = 'qr';
        state.qr = qr;
        log('info', 'QR code ready — scan it from the dashboard');
      }

      if (connection === 'open') {
        state.status = 'open';
        state.qr = null;
        state.connectedAt = Date.now();
        state.phone = jidNumber(sock.user?.id);
        state.name = sock.user?.name || null;
        log('info', `Connected as +${state.phone}`);
      }

      if (connection === 'close') {
        const code = lastDisconnect?.error?.output?.statusCode;
        state.connectedAt = null;
        state.qr = null;

        if (code === DisconnectReason.loggedOut) {
          state.status = 'logged_out';
          state.phone = null;
          state.name = null;
          log('warn', 'Logged out from WhatsApp — clearing session');
          await fs.rm(config.authDir, { recursive: true, force: true });
          sock = null;
          starting = false;
          // fresh session so a new QR is available
          reconnectTimer = setTimeout(startBot, 1500);
          return;
        }

        state.status = 'closed';
        const versionHint = code === 405 ? ' — WhatsApp may have rejected an outdated Web version' : '';
        log('warn', `Connection closed (code ${code ?? 'n/a'})${versionHint} — reconnecting…`);
        starting = false;
        reconnectTimer = setTimeout(startBot, 3000);
      }
    });

    sock.ev.on('messages.upsert', async ({ messages, type }) => {
      if (type !== 'notify') return;
      for (const msg of messages) {
        try {
          await handleMessage(msg);
        } catch (err) {
          state.stats.errors++;
          log('error', `Message handler error: ${err.message}`);
        }
      }
    });
  } catch (err) {
    log('error', `Failed to start bot: ${err.message}`);
    state.status = 'closed';
    reconnectTimer = setTimeout(() => {
      starting = false;
      startBot();
    }, 5000);
    return;
  }
  starting = false;
}

async function handleMessage(msg) {
  if (!msg.message || msg.key.remoteJid === 'status@broadcast') return;

  const jid = msg.key.remoteJid;
  const text = getText(msg.message).trim();
  if (!config.ownerOnly || msg.key.fromMe) {
    const handled = await handleStickerPackSelection({ sock, msg, jid, text });
    if (handled) {
      state.stats.commands++;
      log('info', `Sticker pack selection ${text} from ${jidNumber(msg.key.participant || jid)}`);
      return;
    }
  }
  if (!text.startsWith(config.prefix)) return;

  const [rawCmd, ...args] = text.slice(config.prefix.length).trim().split(/\s+/);
  const cmd = rawCmd?.toLowerCase();
  const handler = commands[cmd];
  if (!handler) return;

  if (cmd === 'public') {
    if (!msg.key.fromMe) return;
  } else if (config.ownerOnly && !msg.key.fromMe) {
    return;
  }

  state.stats.commands++;
  log('info', `${config.prefix}${cmd} from ${jidNumber(msg.key.participant || jid)}`);
  await handler({ sock, msg, jid, args });
}

/** Ask WhatsApp for an 8-character pairing code (alternative to scanning the QR). */
export async function requestPairing(phone) {
  const number = String(phone || '').replace(/\D/g, '');
  if (number.length < 8) throw new Error('Enter the full number with country code, e.g. 94771234567');
  if (!sock) throw new Error('Bot is not ready yet, try again in a few seconds');
  if (sock.authState?.creds?.registered) throw new Error('Already linked to a WhatsApp account');

  const code = await sock.requestPairingCode(number);
  return code?.match(/.{1,4}/g)?.join('-') || code;
}

export async function logoutBot() {
  try {
    await sock?.logout();
  } catch {
    // socket may already be closed — wipe the session manually
    await fs.rm(config.authDir, { recursive: true, force: true });
    sock = null;
    state.status = 'logged_out';
    state.phone = null;
    state.name = null;
    starting = false;
    reconnectTimer = setTimeout(startBot, 1000);
  }
}
