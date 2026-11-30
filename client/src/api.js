const KEY = 'bot-admin-password';

export const getPassword = () => localStorage.getItem(KEY) || '';
export const setPassword = (p) => localStorage.setItem(KEY, p);
export const clearPassword = () => localStorage.removeItem(KEY);

export async function api(path, options = {}) {
  const res = await fetch(`/api${path}`, {
    ...options,
    headers: {
      'Content-Type': 'application/json',
      'x-admin-password': getPassword(),
      ...(options.headers || {}),
    },
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(data.error || `Request failed (${res.status})`);
    err.status = res.status;
    throw err;
  }
  return data;
}
