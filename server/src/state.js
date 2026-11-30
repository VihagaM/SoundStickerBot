// Shared in-memory state exposed to the dashboard.
export const state = {
  status: 'idle', // idle | connecting | qr | open | closed | logged_out
  qr: null, // raw QR string
  phone: null,
  name: null,
  startedAt: Date.now(),
  connectedAt: null,
  stats: { commands: 0, stickers: 0, errors: 0 },
  logs: [],
};

export function log(level, message) {
  const entry = { t: Date.now(), level, message };
  state.logs.push(entry);
  if (state.logs.length > 60) state.logs.shift();
  const line = `[${new Date(entry.t).toISOString()}] ${level.toUpperCase()} ${message}`;
  (level === 'error' ? console.error : console.log)(line);
}
