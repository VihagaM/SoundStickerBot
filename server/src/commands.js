import os from 'node:os';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promises as fs } from 'node:fs';
import { randomBytes } from 'node:crypto';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';
import { downloadMediaMessage } from '@whiskeysockets/baileys';
import { createSoundSticker, sendSoundSticker } from 'wa-sound-sticker';
import { config } from './config.js';
import { state, log } from './state.js';
import { createQueue } from './queue.js';
import { stickerPackCommands } from './sticker-packs.js';

const queue = createQueue(2);
const execFileAsync = promisify(execFile);
const pythonCommands = [
  ...(process.env.PYTHON ? [{ command: process.env.PYTHON, args: [] }] : []),
  ...(process.platform === 'win32'
    ? [
        { command: 'py', args: [] },
        { command: 'python', args: [] },
        { command: 'python3', args: [] },
      ]
    : [
        { command: 'python3', args: [] },
        { command: 'python', args: [] },
      ]),
];
const ytDlpCommands = [
  ...pythonCommands.map(({ command, args }) => ({ command, args: [...args, '-m', 'yt_dlp'] })),
  { command: 'yt-dlp', args: [] },
];
const moderationScript = path.join(path.dirname(fileURLToPath(import.meta.url)), 'moderate_video.py');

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

function findTikTokUrl(args) {
  const candidate = args.find((arg) => /^https?:\/\//i.test(arg));
  if (!candidate) return null;

  let url;
  try {
    url = new URL(candidate);
  } catch {
    throw new Error('That TikTok link is not a valid URL.');
  }

  const hostname = url.hostname.toLowerCase();
  if (
    !['http:', 'https:'].includes(url.protocol) ||
    !(hostname === 'tiktok.com' || hostname.endsWith('.tiktok.com'))
  ) {
    throw new Error('Only TikTok links are supported.');
  }

  return url.href;
}

async function downloadTikTokVideo(url, directory) {
  const args = [
    '--no-playlist',
    '--no-progress',
    '--no-write-thumbnail',
    '--no-write-info-json',
    '--max-filesize',
    `${config.maxVideoMb}M`,
    '--format',
    'best[ext=mp4]/best',
    '--merge-output-format',
    'mp4',
    '--output',
    path.join(directory, '%(id)s.%(ext)s'),
    url,
  ];
  let downloaded = false;
  let missingImpersonation = false;
  for (const { command, args: commandArgs } of ytDlpCommands) {
    try {
      await execFileAsync(command, [...commandArgs, ...args], {
        timeout: 120_000,
        windowsHide: true,
        maxBuffer: 1024 * 1024,
      });
      downloaded = true;
      break;
    } catch (err) {
      if (err.code === 'ENOENT') continue;
      const details = err.stderr?.trim();
      if (details?.includes('no impersonate target is available')) {
        missingImpersonation = true;
        continue;
      }
      throw new Error(
        details ? `TikTok download failed: ${details.slice(-500)}` : `TikTok download failed: ${err.message}`,
      );
    }
  }

  if (!downloaded) {
    if (missingImpersonation) {
      throw new Error(
        'TikTok requires yt-dlp impersonation support. Install server/requirements.txt with `python -m pip install -r server/requirements.txt`, then restart the bot.',
      );
    }
    throw new Error(
      'TikTok links require yt-dlp. Install it with `python -m pip install -r server/requirements.txt` and restart the bot.',
    );
  }

  const files = await fs.readdir(directory);
  const videoFile = files.find((file) => /\.(mp4|m4v|mov|webm|mkv)$/i.test(file));
  if (!videoFile) throw new Error('TikTok did not provide a downloadable video.');
  return path.join(directory, videoFile);
}

async function moderateVideo(filePath, durationSec) {
  for (const { command, args } of pythonCommands) {
    try {
      const { stdout } = await execFileAsync(
        command,
        [...args, moderationScript, filePath, String(durationSec)],
        { timeout: 120_000, windowsHide: true, maxBuffer: 1024 * 1024 },
      );
      const result = JSON.parse(stdout);
      if (typeof result.blocked !== 'boolean') {
        throw new Error('Video moderation returned an invalid result.');
      }
      return result.blocked;
    } catch (err) {
      if (err.code === 'ENOENT') continue;
      const details = err.stderr?.trim();
      throw new Error(
        details ? `Video moderation failed: ${details.slice(-500)}` : `Video moderation failed: ${err.message}`,
      );
    }
  }

  throw new Error('Python is required for local video moderation.');
}

async function hasAudioTrack(filePath) {
  try {
    const { stdout } = await execFileAsync(
      'ffprobe',
      [
        '-v',
        'error',
        '-select_streams',
        'a:0',
        '-show_entries',
        'stream=index',
        '-of',
        'csv=p=0',
        filePath,
      ],
      { timeout: 15_000, windowsHide: true, maxBuffer: 128 * 1024 },
    );
    return Boolean(stdout.trim());
  } catch (err) {
    if (err.code === 'ENOENT') throw new Error('ffprobe is required to check for video audio tracks.');
    const details = err.stderr?.trim();
    throw new Error(
      details ? `Could not inspect the video's audio track: ${details.slice(-300)}` : `Could not inspect the video's audio track: ${err.message}`,
    );
  }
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
    `• ${config.prefix}ass — reply to a video or send a TikTok link\n` +
    `• ${config.prefix}alive — check if the bot is running\n` +
    `• ${config.prefix}guide — show how to use the bot\n` +
    `• ${config.prefix}ping — check the bot's response\n` +
    `• ${config.prefix}owner — show the bot owner's contact\n` +
    `• ${config.prefix}save / ${config.prefix}makepack — create shared sticker packs (owner only)\n` +
    `• ${config.prefix}stickerpack — browse and receive a sticker pack\n` +
    `• ${config.prefix}deletepack <number> — delete a shared pack (owner only)\n` +
    `• ${config.prefix}public on|off — allow or restrict bot commands (owner only)`;

  await sock.sendMessage(jid, { text }, { quoted: msg });
  log('info', `.alive answered in ${Date.now() - t0}ms`);
}

/* ───────────────────────────── .guide ───────────────────────────── */
async function guideCommand({ sock, msg, jid }) {
  const text = [
    `*${config.botName} Guide*`,
    '',
    '*🎞️ Make a sound sticker*',
    `• Reply to a video with \`${config.prefix}ass\`.`,
    `• Or send \`${config.prefix}ass <TikTok link>\`.`,
    '',
    '*📦 Sticker packs*',
    '1. Bot owner: reply to a sticker with `.save` (repeat for 15 stickers).',
    '2. Bot owner: use `.makepack` to publish the next numbered pack.',
    `3. Anyone: use \`${config.prefix}stickerpack\`, then reply to its menu with the pack number.`,
    `4. Bot owner: use \`${config.prefix}deletepack <number>\` and confirm to remove a pack.`,
    'Pack requests have a 60-second cooldown per user in each chat.',
    '',
    '*ℹ️ Other commands*',
    `• ${config.prefix}alive — bot status and command list`,
    `• ${config.prefix}ping — check if the bot is online`,
    `• ${config.prefix}owner — show the bot owner's contact`,
    `• ${config.prefix}public on|off — change public access (owner only)`,
  ].join('\n');

  await sock.sendMessage(jid, { text }, { quoted: msg });
}

/* ────────────────────────────── .ping ────────────────────────────── */
async function pingCommand({ sock, msg, jid }) {
  await sock.sendMessage(jid, { text: '🏓 Pong! Bot is online.' }, { quoted: msg });
}

/* ────────────────────────────── .owner ───────────────────────────── */
async function ownerCommand({ sock, msg, jid }) {
  const text = [
    '╭───〔 *BOT OWNER* 〕───╮',
    '│',
    '│ 👤 *Name:* ChEeNa',
    '│ 📞 *Contact:* `0721809950`',
    '│',
    '╰──────────────────────╯',
    '_Feel free to reach out for support!_'
  ].join('\n');

  await sock.sendMessage(jid, { text }, { quoted: msg });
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
  let tiktokUrl;
  try {
    tiktokUrl = findTikTokUrl(args);
  } catch (err) {
    await sock.sendMessage(jid, { text: `❌ ${err.message}` }, { quoted: msg });
    return;
  }

  const target = tiktokUrl ? null : findTargetVideo(msg);
  if (!tiktokUrl && !target) {
    await sock.sendMessage(
      jid,
      {
        text:
          `🎬 *වීඩියෝ එකකට reply කරලා* \`${config.prefix}ass\` කියලා type කරන්න.\n\n` +
          `Reply to a video with \`${config.prefix}ass\`, or send \`${config.prefix}ass <TikTok link>\`.`,
      },
      { quoted: msg },
    );
    return;
  }

  const maxBytes = config.maxVideoMb * 1024 * 1024;
  const size = target ? Number(target.video.fileLength || 0) : 0;
  if (size > maxBytes) {
    await sock.sendMessage(
      jid,
      { text: `❌ අනේ ඒක දිගයිනෙ අයියා.... වීඩියෝ එක ලොකු වැඩියි (max ${config.maxVideoMb} MB).` },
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
    let downloadDir = null;
    try {
      let filePath = tmp;
      if (tiktokUrl) {
        downloadDir = await fs.mkdtemp(path.join(os.tmpdir(), 'as_tiktok_'));
        filePath = await downloadTikTokVideo(tiktokUrl, downloadDir);
      } else {
        const buffer = await downloadMediaMessage(target.downloadMsg, 'buffer', {}, {
          logger: sock.logger,
          reuploadRequest: sock.updateMediaMessage,
        });
        await fs.writeFile(tmp, buffer);
      }

      const { size: downloadedSize } = await fs.stat(filePath);
      if (downloadedSize > maxBytes) {
        throw new Error(`Video is too large (max ${config.maxVideoMb} MB).`);
      }

      if (!(await hasAudioTrack(filePath))) {
        throw new Error('This video has no audio track and cannot be made into a sound sticker. Please send a video with audio.');
      }

      const clipDurationSec = durationSec || config.maxDurationSec;
      if (await moderateVideo(filePath, clipDurationSec)) {
        throw new Error('This video may contain explicit nudity and cannot be made into a sticker.');
      }

      let stickerMedia;
      try {
        stickerMedia = await createSoundSticker({
          filePath,
          useVideoAudio: true,
          fit,
          durationSec,
          maxDurationSec: config.maxDurationSec,
          packName: config.packName,
          publisher: config.publisher,
          emojis: ['🔊'],
        });
      } catch (err) {
        const details = err.stderr?.toString().trim();
        throw new Error(
          details
            ? `Sound sticker conversion failed: ${details.slice(-400)}`
            : `Sound sticker conversion failed: ${err.message}`,
        );
      }

      if (!stickerMedia.audioBuffer?.length || !stickerMedia.audioSeconds) {
        throw new Error('Could not extract audio from this video. Please send a video with an audio track.');
      }

      const res = await sendSoundSticker(sock, jid, {
        ...stickerMedia,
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
      log('error', `.ass failed: ${err.message}`);
      await react(sock, msg, '❌');
      await sock.sendMessage(
        jid,
        { text: `❌ Sound sticker හදන්න බැරි වුණා.\n_${err.message}_` },
        { quoted: msg },
      );
    } finally {
      if (downloadDir) {
        await fs.rm(downloadDir, { recursive: true, force: true }).catch((err) => {
          if (err.code !== 'ENOENT') log('warn', `Could not remove temporary TikTok download: ${err.message}`);
        });
      } else {
        await fs.unlink(tmp).catch((err) => {
          if (err.code !== 'ENOENT') log('warn', `Could not remove temporary video: ${err.message}`);
        });
      }
    }
  });
}

export const commands = {
  ...stickerPackCommands,
  alive: aliveCommand,
  ass: soundStickerCommand,
  guide: guideCommand,
  owner: ownerCommand,
  ping: pingCommand,
  public: publicCommand,
};
