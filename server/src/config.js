import 'dotenv/config';

const bool = (v, d) => (v === undefined ? d : ['1', 'true', 'yes', 'on'].includes(String(v).toLowerCase()));

export const config = {
  port: Number(process.env.PORT) || 3001,
  prefix: process.env.BOT_PREFIX || '.',
  botName: process.env.BOT_NAME || 'Sound Sticker Bot',
  packName: process.env.STICKER_PACK_NAME || 'Sound Stickers',
  publisher: process.env.STICKER_PUBLISHER || 'SoundStickerBot',
  // true → only the linked account itself can use commands
  ownerOnly: bool(process.env.OWNER_ONLY, false),
  // max clip length in seconds (library hard-caps at 10)
  maxDurationSec: Math.min(Number(process.env.MAX_DURATION_SEC) || 10, 10),
  // max video size accepted (MB)
  maxVideoMb: Number(process.env.MAX_VIDEO_MB) || 25,
  // optional dashboard password
  adminPassword: process.env.ADMIN_PASSWORD || '',
  authDir: process.env.AUTH_DIR || 'auth',
};
