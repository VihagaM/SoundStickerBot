import os from 'node:os';
import path from 'node:path';
import { promises as fs } from 'node:fs';
import { randomBytes } from 'node:crypto';
import { downloadMediaMessage } from '@whiskeysockets/baileys';
import { sendSoundSticker } from 'wa-sound-sticker';
import { config } from './config.js';
import { state, log } from './state.js';
import { createQueue } from './queue.js';

const queue = createQueue(2);

const fmtUptime = (ms) => {
  const s = Math.floor(ms / 1000);
  const d = Math.floor(s / 86400);
  const h = Math.floor((s % 86400) / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  return [d && `${d}d`, h && `${h}h`, m && `${m}m`, `${sec}s`].filter(Boolean).join(' ');
};

/** Pull plain text out of any WhatsApp message shape. */
export function getText(message) {
  if (!message) return '';
  const m =
    message.ephemeralMessage?.message ||
    message.viewOnceMessage?.message ||
    message.documentWithCaptionMessage?.message ||
    message;
  return (
    m.conversation ||
    m.extendedTextMessage?.text ||
    m.videoMessage?.caption ||
    m.imageMessage?.caption ||
    ''
  );
}

function unwrap(message) {
  return (
    message?.ephemeralMessage?.message ||
    message?.viewOnceMessage?.message ||
    message?.viewOnceMessageV2?.message ||
    message?.documentWithCaptionMessage?.message ||
    message
  );
}

/**
 * Find the video this command refers to:
 *  1. the message being replied to (quoted), or
 *  2. the command message itself if it is a video with ".as" as caption.
 */
function findTargetVideo(msg) {
  const body = unwrap(msg.message);
  const ctx =
    body?.extendedTextMessage?.contextInfo ||
    body?.videoMessage?.contextInfo ||
    body?.imageMessage?.contextInfo;

  if (ctx?.quotedMessage) {
    const quoted = unwrap(ctx.quotedMessage);
    if (quoted?.videoMessage) {
      return {
        video: quoted.videoMessage,
        downloadMsg: {
          key: {
            remoteJid: msg.key.remoteJid,
            id: ctx.stanzaId,
            participant: ctx.participant,
            fromMe: false,
          },
          message: quoted,
        },
      };
    }
  }
  if (body?.videoMessage) {
    return { video: body.videoMessage, downloadMsg: { key: msg.key, message: body } };
  }
  return null;
}

const react = (sock, msg, emoji) =>
  sock.sendMessage(msg.key.remoteJid, { react: { text: emoji, key: msg.key } }).catch(() => {});

/* ───────────────────────────── .alive ───────────────────────────── */
async function aliveCommand({ sock, msg, jid }) {
  const t0 = Date.now();
  const up = fmtUptime(Date.now() - state.startedAt);
  const text =
    `*🔊 ${config.botName}*\n\n` +
    `✅ Bot is *alive* and running!\n\n` +
    `⏱️ Uptime : ${up}\n` +
    `🧠 Memory : ${(process.memoryUsage().rss / 1024 / 1024).toFixed(0)} MB\n` +
    `🖥️ Host   : ${os.platform()} • Node ${process.version}\n` +
    `🎞️ Stickers made : ${state.stats.stickers}\n\n` +
    `*Commands*\n` +
    `• ${config.prefix}as — reply to a video to make a sound sticker\n` +
    `• ${config.prefix}alive — check if the bot is running\n` +
    `• ${config.prefix}public on|off — allow or restrict bot commands (owner only)`;

  await sock.sendMessage(jid, { text }, { quoted: msg });
  log('info', `.alive answered in ${Date.now() - t0}ms`);
}

/* ────────────────────────────── .public ───────────────────────────── */
async function publicCommand({ sock, msg, jid, args }) {
  const mode = args[0]?.toLowerCase();

  if (mode === 'on') {
    config.ownerOnly = false;
  } else if (mode === 'off') {
    config.ownerOnly = true;
  } else if (mode) {
    await sock.sendMessage(
      jid,
      { text: `Usage: \`${config.prefix}public on\` or \`${config.prefix}public off\`` },
      { quoted: msg },
    );
    return;
  }

  const isPublic = !config.ownerOnly;
  await sock.sendMessage(
    jid,
    {
      text: isPublic
        ? '🌐 Public mode is *ON* — anyone can use bot commands.'
        : '🔒 Public mode is *OFF* — only you can use bot commands.',
    },
    { quoted: msg },
  );
  log('info', `.public ${mode || 'status'} → ownerOnly=${config.ownerOnly}`);
}

/* ────────────────────────────── .as ─────────────────────────────── */
async function soundStickerCommand({ sock, msg, jid, args }) {
  const target = findTargetVideo(msg);
  if (!target) {
    await sock.sendMessage(
      jid,
      {
        text:
          `🎬 *වීඩියෝ එකකට reply කරලා* \`${config.prefix}as\` කියලා type කරන්න.\n\n` +
          `Reply to a video with \`${config.prefix}as\` to turn it into a sound sticker.`,
      },
      { quoted: msg },
    );
    return;
  }

  const size = Number(target.video.fileLength || 0);
  if (size > config.maxVideoMb * 1024 * 1024) {
    await sock.sendMessage(
      jid,
      { text: `❌ වීඩියෝ එක ලොකු වැඩියි (max ${config.maxVideoMb} MB).` },
      { quoted: msg },
    );
    return;
  }

  // optional args: ".as 6" → 6s, ".as contain" → don't crop
  let fit = 'cover';
  let durationSec = null;
  for (const a of args) {
    if (['contain', 'cover'].includes(a.toLowerCase())) fit = a.toLowerCase();
    else if (!Number.isNaN(Number(a)) && Number(a) > 0) durationSec = Math.min(Number(a), config.maxDurationSec);
  }

  await react(sock, msg, '⏳');

  await queue.add(async () => {
    const tmp = path.join(os.tmpdir(), `as_${randomBytes(6).toString('hex')}.mp4`);
    try {
      const buffer = await downloadMediaMessage(target.downloadMsg, 'buffer', {}, {
        logger: sock.logger,
        reuploadRequest: sock.updateMediaMessage,
      });
      await fs.writeFile(tmp, buffer);

      const res = await sendSoundSticker(sock, jid, {
        filePath: tmp,
        useVideoAudio: true,
        fit,
        durationSec,
        maxDurationSec: config.maxDurationSec,
        packName: config.packName,
        publisher: config.publisher,
        emojis: ['🔊'],
        quoted: msg,
      });

      state.stats.stickers++;
      log(
        'info',
        `Sound sticker sent to ${jid.split('@')[0]} (${(res.webpBytes / 1024).toFixed(0)}KB webp, ${res.audioSeconds}s audio)`,
      );
      await react(sock, msg, '✅');
    } catch (err) {
      state.stats.errors++;
      log('error', `.as failed: ${err.message}`);
      await react(sock, msg, '❌');
      await sock.sendMessage(
        jid,
        { text: `❌ Sound sticker හදන්න බැරි වුණා.\n_${err.message}_` },
        { quoted: msg },
      );
    } finally {
      fs.unlink(tmp).catch(() => {});
    }
  });
}

export const commands = {
  alive: aliveCommand,
  as: soundStickerCommand,
  public: publicCommand,
};
