import { promises as fs } from 'node:fs';
import path from 'node:path';
import { randomBytes } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { downloadMediaMessage } from '@whiskeysockets/baileys';
import { config } from './config.js';
import { createQueue } from './queue.js';
import { log } from './state.js';

const PACK_SIZE = 15;
const MAX_STICKER_BYTES = 1024 * 1024;
const SEND_COOLDOWN_MS = 60_000;
const SEND_INTERVAL_MS = 2_000;
const MENU_LIFETIME_MS = 15 * 60_000;
const storageQueue = createQueue(1);
const menus = new Map();
const sendCooldowns = new Map();
const deleteConfirmations = new Map();
let activePackSend = null;
const dataDirectory = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../sticker-packs');
const pendingDirectory = path.join(dataDirectory, 'pending');
const packsDirectory = path.join(dataDirectory, 'packs');
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const DELETE_CONFIRMATION_MS = 30_000;
const parsePackNumber = (value) => {
  if (!/^\d+$/.test(value || '')) return NaN;
  const number = Number(value);
  return Number.isSafeInteger(number) ? number : NaN;
};

function unwrap(message) {
  return (
    message?.ephemeralMessage?.message ||
    message?.viewOnceMessage?.message ||
    message?.viewOnceMessageV2?.message ||
    message?.documentWithCaptionMessage?.message ||
    message
  );
}

function findQuotedSticker(msg) {
  const body = unwrap(msg.message);
  const context = body?.extendedTextMessage?.contextInfo;
  const quoted = unwrap(context?.quotedMessage);
  if (!quoted?.stickerMessage) return null;

  return {
    sticker: quoted.stickerMessage,
    downloadMsg: {
      key: {
        remoteJid: msg.key.remoteJid,
        id: context.stanzaId,
        participant: context.participant,
        fromMe: false,
      },
      message: quoted,
    },
  };
}

async function getStickerFiles(directory) {
  let names;
  try {
    names = await fs.readdir(directory);
  } catch (err) {
    if (err.code === 'ENOENT') return [];
    throw err;
  }

  return names
    .filter((name) => /^\d+\.webp$/i.test(name))
    .sort((a, b) => Number.parseInt(a, 10) - Number.parseInt(b, 10));
}

async function getPackNumbers() {
  let entries;
  try {
    entries = await fs.readdir(packsDirectory, { withFileTypes: true });
  } catch (err) {
    if (err.code === 'ENOENT') return [];
    throw err;
  }

  return entries
    .filter((entry) => entry.isDirectory())
    .map((entry) => /^pack-(\d+)$/.exec(entry.name))
    .filter(Boolean)
    .map((match) => Number(match[1]))
    .sort((a, b) => a - b);
}

async function getPublishedPacks() {
  const numbers = await getPackNumbers();
  const packs = [];
  for (const number of numbers) {
    const directory = path.join(packsDirectory, `pack-${number}`);
    const files = await getStickerFiles(directory);
    if (files.length === PACK_SIZE) {
      packs.push({
        number,
        name: `ChEeNa's Bot sticker Pack ${number}`,
        directory,
        files,
      });
    }
  }
  return packs;
}

async function saveCommand({ sock, msg, jid }) {
  if (!msg.key.fromMe) {
    await sock.sendMessage(jid, { text: 'Only the bot owner can save stickers to the shared packs.' }, { quoted: msg });
    return;
  }

  const target = findQuotedSticker(msg);
  if (!target) {
    await sock.sendMessage(jid, { text: `Reply to a sticker with \`.save\`.` }, { quoted: msg });
    return;
  }

  try {
    const count = await storageQueue.add(async () => {
      await fs.mkdir(pendingDirectory, { recursive: true });
      const files = await getStickerFiles(pendingDirectory);
      if (files.length >= PACK_SIZE) return { saved: false, count: files.length };

      const sticker = await downloadMediaMessage(target.downloadMsg, 'buffer', {}, {
        logger: sock.logger,
        reuploadRequest: sock.updateMediaMessage,
      });
      if (!sticker.length || sticker.length > MAX_STICKER_BYTES) {
        throw new Error('Sticker file is empty or larger than 1 MB.');
      }

      const number = files.length + 1;
      await fs.writeFile(path.join(pendingDirectory, `${number}.webp`), sticker, { flag: 'wx' });
      return { saved: true, count: number };
    });

    if (!count.saved) {
      await sock.sendMessage(
        jid,
        { text: `The saved set is full (${count.count}/${PACK_SIZE}). Use \`.makepack\` before saving more.` },
        { quoted: msg },
      );
      return;
    }

    const nextStep = count.count === PACK_SIZE ? ` Use \`.makepack\` to publish it.` : '';
    await sock.sendMessage(
      jid,
      { text: `✅ Saved sticker ${count.count}/${PACK_SIZE}.${nextStep}` },
      { quoted: msg },
    );
  } catch (err) {
    log('error', `.save failed: ${err.message}`);
    await sock.sendMessage(jid, { text: `❌ Could not save that sticker: ${err.message}` }, { quoted: msg });
  }
}

async function makePackCommand({ sock, msg, jid }) {
  if (!msg.key.fromMe) {
    await sock.sendMessage(jid, { text: 'Only the bot owner can publish sticker packs.' }, { quoted: msg });
    return;
  }

  try {
    const result = await storageQueue.add(async () => {
      const files = await getStickerFiles(pendingDirectory);
      if (files.length !== PACK_SIZE) return { count: files.length };

      const existingNumbers = await getPackNumbers();
      const number = (existingNumbers[existingNumbers.length - 1] || 0) + 1;
      await fs.mkdir(packsDirectory, { recursive: true });
      await fs.rename(pendingDirectory, path.join(packsDirectory, `pack-${number}`));
      return { number };
    });

    if (!result.number) {
      await sock.sendMessage(
        jid,
        { text: `Save exactly ${PACK_SIZE} stickers first. Current set: ${result.count}/${PACK_SIZE}.` },
        { quoted: msg },
      );
      return;
    }

    await sock.sendMessage(
      jid,
      { text: `✅ Published *ChEeNa's Bot sticker Pack ${result.number}* with ${PACK_SIZE} stickers.` },
      { quoted: msg },
    );
  } catch (err) {
    log('error', `.makepack failed: ${err.message}`);
    await sock.sendMessage(jid, { text: `❌ Could not publish the sticker pack: ${err.message}` }, { quoted: msg });
  }
}

async function deletePackCommand({ sock, msg, jid, args }) {
  if (!msg.key.fromMe) {
    await sock.sendMessage(jid, { text: 'Only the bot owner can delete sticker packs.' }, { quoted: msg });
    return;
  }

  const key = senderChatKey(msg, jid);
  if (args[0]?.toLowerCase() === 'confirm') {
    const number = parsePackNumber(args[1]);
    const confirmation = deleteConfirmations.get(key);
    if (
      !Number.isSafeInteger(number) ||
      number < 1 ||
      args.length !== 2 ||
      !confirmation ||
      confirmation.number !== number ||
      confirmation.expiresAt <= Date.now()
    ) {
      deleteConfirmations.delete(key);
      await sock.sendMessage(
        jid,
        { text: `No matching delete request. Start with \`${config.prefix}deletepack <number>\`.` },
        { quoted: msg },
      );
      return;
    }

    deleteConfirmations.delete(key);
    try {
      const deleted = await storageQueue.add(async () => {
        if (!(await getPackNumbers()).includes(number)) return false;
        const directory = path.join(packsDirectory, `pack-${number}`);
        await fs.rm(directory, { recursive: true });
        return true;
      });

      if (!deleted) {
        await sock.sendMessage(jid, { text: `Sticker pack ${number} no longer exists.` }, { quoted: msg });
        return;
      }

      for (const menu of menus.values()) {
        menu.invalidatedNumbers ||= new Set();
        menu.invalidatedNumbers.add(number);
        menu.packs = menu.packs.filter((pack) => pack.number !== number);
      }
      await sock.sendMessage(
        jid,
        {
          text: `✅ Deleted *ChEeNa's Bot sticker Pack ${number}*. Other pack numbers and pending stickers were left unchanged.`,
        },
        { quoted: msg },
      );
    } catch (err) {
      log('error', `.deletepack failed: ${err.message}`);
      await sock.sendMessage(jid, { text: `❌ Could not delete sticker pack ${number}: ${err.message}` }, { quoted: msg });
    }
    return;
  }

  const number = parsePackNumber(args[0]);
  if (!Number.isSafeInteger(number) || number < 1 || args.length !== 1) {
    await sock.sendMessage(
      jid,
      { text: `Usage: \`${config.prefix}deletepack <number>\`` },
      { quoted: msg },
    );
    return;
  }

  let exists;
  try {
    exists = (await getPackNumbers()).includes(number);
  } catch (err) {
    log('error', `.deletepack lookup failed: ${err.message}`);
    await sock.sendMessage(jid, { text: `❌ Could not check sticker packs: ${err.message}` }, { quoted: msg });
    return;
  }
  if (!exists) {
    await sock.sendMessage(jid, { text: `Sticker pack ${number} does not exist.` }, { quoted: msg });
    return;
  }

  const confirmation = { number, expiresAt: Date.now() + DELETE_CONFIRMATION_MS };
  deleteConfirmations.set(key, confirmation);
  const timer = setTimeout(() => {
    if (deleteConfirmations.get(key) === confirmation) deleteConfirmations.delete(key);
  }, DELETE_CONFIRMATION_MS);
  timer.unref?.();

  await sock.sendMessage(
    jid,
    {
      text:
        `⚠️ This will permanently delete *ChEeNa's Bot sticker Pack ${number}*.\n` +
        `Confirm within 30 seconds with \`${config.prefix}deletepack confirm ${number}\`.`,
    },
    { quoted: msg },
  );
}

async function stickerPackCommand({ sock, msg, jid }) {
  try {
    const packs = await getPublishedPacks();
    if (!packs.length) {
      await sock.sendMessage(
        jid,
        { text: 'No sticker packs are published yet.' },
        { quoted: msg },
      );
      return;
    }

    const text =
      '*Sticker Packs*\n\n' +
      packs.map((pack) => `${pack.number}. ${pack.name}`).join('\n') +
      '\n\nReply to this message with a pack number to receive its 15 stickers.';
    const menuMessage = await sock.sendMessage(jid, { text }, { quoted: msg });
    const menuId = menuMessage?.key?.id;
    if (!menuId) throw new Error('WhatsApp did not return an ID for the sticker pack menu.');

    const menu = { jid, packs, expiresAt: Date.now() + MENU_LIFETIME_MS };
    menus.set(menuId, menu);
    const cleanup = setTimeout(() => {
      if (menus.get(menuId) === menu) menus.delete(menuId);
    }, MENU_LIFETIME_MS);
    cleanup.unref?.();
  } catch (err) {
    log('error', `.stickerpack failed: ${err.message}`);
    await sock.sendMessage(jid, { text: `❌ Could not show sticker packs: ${err.message}` }, { quoted: msg });
  }
}

function senderChatKey(msg, jid) {
  const senderJid = msg.key.participant || jid;
  const sender = senderJid.split('@')[0].split(':')[0] || senderJid;
  return `${jid}:${sender}`;
}

async function acquireSendCooldown(sock, msg, jid) {
  const key = senderChatKey(msg, jid);
  const now = Date.now();
  const cooldown = sendCooldowns.get(key);
  if (cooldown && (cooldown.inProgress || cooldown.expiresAt > now)) {
    if (!cooldown.notified) {
      cooldown.notified = true;
      const notice = cooldown.inProgress
        ? 'Your sticker pack is already being sent. Please wait until it finishes.'
        : `Please wait ${Math.ceil((cooldown.expiresAt - now) / 1000)}s before requesting another pack.`;
      await sock.sendMessage(jid, { text: `⏳ ${notice} Pack cooldown: 60 seconds per user.` }, { quoted: msg });
    }
    return false;
  }

  const nextCooldown = { inProgress: true, expiresAt: 0, notified: false };
  if (activePackSend) {
    await sock.sendMessage(
      jid,
      { text: '⏳ Another sticker pack is being sent. Please wait until it finishes.' },
      { quoted: msg },
    );
    return false;
  }

  sendCooldowns.set(key, nextCooldown);
  activePackSend = nextCooldown;
  return { key, cooldown: nextCooldown };
}

function finishSendCooldown(cooldownRef) {
  if (!cooldownRef) return;
  const { key, cooldown } = cooldownRef;
  if (sendCooldowns.get(key) !== cooldown) return;

  if (activePackSend === cooldown) activePackSend = null;
  cooldown.inProgress = false;
  cooldown.expiresAt = Date.now() + SEND_COOLDOWN_MS;
  const cleanup = setTimeout(() => {
    if (sendCooldowns.get(key) === cooldown) sendCooldowns.delete(key);
  }, SEND_COOLDOWN_MS);
  cleanup.unref?.();
}

export async function handleStickerPackSelection({ sock, msg, jid, text }) {
  const selection = text.trim();
  const context = unwrap(msg.message)?.extendedTextMessage?.contextInfo;
  if (!/^\d+$/.test(selection) || !context?.stanzaId) return false;

  const menu = menus.get(context.stanzaId);
  if (!menu || menu.jid !== jid) return false;
  if (menu.expiresAt <= Date.now()) {
    menus.delete(context.stanzaId);
    await sock.sendMessage(jid, { text: 'That sticker pack menu expired. Type `.stickerpack` to open a new one.' }, { quoted: msg });
    return true;
  }

  const pack = menu.packs.find((item) => item.number === Number(selection));
  if (!pack) {
    const text = menu.invalidatedNumbers?.has(Number(selection))
      ? `That pack was deleted. Type \`${config.prefix}stickerpack\` to open a fresh menu.`
      : 'Reply with a pack number shown in the menu.';
    await sock.sendMessage(jid, { text }, { quoted: msg });
    return true;
  }

  let stickers;
  try {
    stickers = await storageQueue.add(async () => {
      const currentPack = (await getPublishedPacks()).find((item) => item.number === pack.number);
      if (!currentPack) return null;
      return Promise.all(
        currentPack.files.map((file) => fs.readFile(path.join(currentPack.directory, file))),
      );
    });
  } catch (err) {
    log('error', `.stickerpack load failed: ${err.message}`);
    await sock.sendMessage(jid, { text: `❌ Could not load that sticker pack: ${err.message}` }, { quoted: msg });
    return true;
  }
  if (!stickers) {
    await sock.sendMessage(
      jid,
      { text: `That pack is no longer available. Type \`${config.prefix}stickerpack\` to refresh the menu.` },
      { quoted: msg },
    );
    return true;
  }

  const cooldown = await acquireSendCooldown(sock, msg, jid);
  if (cooldown === false) return true;

  let sent = 0;
  try {
    await sock.sendMessage(
      jid,
      { text: `📦 Sending *${pack.name}* (${PACK_SIZE} stickers)...` },
      { quoted: msg },
    );
    for (const sticker of stickers) {
      await sock.sendMessage(jid, { sticker });
      sent++;
      if (sent < stickers.length) await wait(SEND_INTERVAL_MS);
    }
  } catch (err) {
    log('error', `.stickerpack send failed after ${sent}/${PACK_SIZE}: ${err.message}`);
    await sock.sendMessage(
      jid,
      { text: `❌ Could not finish sending the pack (${sent}/${PACK_SIZE} stickers sent).` },
      { quoted: msg },
    );
  } finally {
    finishSendCooldown(cooldown);
  }

  return true;
}

export const stickerPackCommands = {
  deletepack: deletePackCommand,
  save: saveCommand,
  makepack: makePackCommand,
  stickerpack: stickerPackCommand,
};
