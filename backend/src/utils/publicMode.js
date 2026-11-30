import fs from 'node:fs';
import path from 'node:path';
import config from '../config.js';

const PUBLIC_MODE_FILE = path.join(config.authDir, 'public-mode.json');
let publicMode = false;

export const loadPublicMode = () => {
  try {
    if (!fs.existsSync(PUBLIC_MODE_FILE)) return false;
    const data = JSON.parse(fs.readFileSync(PUBLIC_MODE_FILE, 'utf8'));
    publicMode = data?.enabled === true;
  } catch {
    publicMode = false;
  }
  return publicMode;
};

export const isPublicMode = () => publicMode;

export const setPublicMode = (enabled) => {
  publicMode = Boolean(enabled);
  fs.mkdirSync(config.authDir, { recursive: true });
  fs.writeFileSync(PUBLIC_MODE_FILE, JSON.stringify({ enabled: publicMode }, null, 2));
  return publicMode;
};

loadPublicMode();
