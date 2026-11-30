import { useCallback, useEffect, useState } from 'react';
import { api, getPassword, setPassword, clearPassword } from './api.js';

const STATUS = {
  idle: { label: 'Starting…', dot: 'bg-zinc-500' },
  connecting: { label: 'Connecting…', dot: 'bg-amber-400' },
  qr: { label: 'Waiting for scan', dot: 'bg-sky-400' },
  open: { label: 'Online', dot: 'bg-wa' },
  closed: { label: 'Reconnecting…', dot: 'bg-amber-400' },
  logged_out: { label: 'Logged out', dot: 'bg-red-500' },
};

const fmtUptime = (ms) => {
  const s = Math.floor(ms / 1000);
  const d = Math.floor(s / 86400);
  const h = Math.floor((s % 86400) / 3600);
  const m = Math.floor((s % 3600) / 60);
  return d ? `${d}d ${h}h` : h ? `${h}h ${m}m` : `${m}m ${s % 60}s`;
};

function Card({ title, children, className = '' }) {
  return (
    <section className={`rounded-2xl border border-line bg-panel/80 p-5 backdrop-blur ${className}`}>
      {title && <h2 className="mb-4 text-xs font-semibold uppercase tracking-[0.18em] text-zinc-400">{title}</h2>}
      {children}
    </section>
  );
}

function Stat({ label, value }) {
  return (
    <div className="rounded-xl border border-line bg-ink/60 px-4 py-3">
      <div className="text-2xl font-bold text-white tabular-nums">{value}</div>
      <div className="text-xs text-zinc-400">{label}</div>
    </div>
  );
}

/* ───────────────────────── password gate ───────────────────────── */
function Login({ onDone, error }) {
  const [pw, setPw] = useState('');
  return (
    <div className="grid min-h-screen place-items-center px-4">
      <form
        onSubmit={(e) => {
          e.preventDefault();
          setPassword(pw);
          onDone();
        }}
        className="w-full max-w-sm rounded-2xl border border-line bg-panel p-6"
      >
        <div className="mb-1 text-3xl">🔒</div>
        <h1 className="text-xl font-bold">Dashboard locked</h1>
        <p className="mb-4 text-sm text-zinc-400">Enter the admin password to continue.</p>
        <input
          type="password"
          autoFocus
          value={pw}
          onChange={(e) => setPw(e.target.value)}
          className="mb-3 w-full rounded-lg border border-line bg-ink px-3 py-2 outline-none focus:border-wa"
          placeholder="Password"
        />
        {error && <p className="mb-3 text-sm text-red-400">{error}</p>}
        <button className="w-full rounded-lg bg-wa py-2 font-semibold text-black transition hover:brightness-110">
          Unlock
        </button>
      </form>
    </div>
  );
}

/* ───────────────────────── link-device card ───────────────────────── */
function LinkCard({ data }) {
  const [tab, setTab] = useState('qr');
  const [phone, setPhone] = useState('');
  const [code, setCode] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);

  const getCode = async (e) => {
    e.preventDefault();
    setErr('');
    setCode('');
    setBusy(true);
    try {
      const r = await api('/pairing-code', { method: 'POST', body: JSON.stringify({ phone }) });
      setCode(r.code);
    } catch (e2) {
      setErr(e2.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card title="Link WhatsApp">
      <div className="mb-4 inline-flex rounded-lg border border-line bg-ink p-1 text-sm">
        {[
          ['qr', 'QR code'],
          ['code', 'Pairing code'],
        ].map(([id, label]) => (
          <button
            key={id}
            onClick={() => setTab(id)}
            className={`rounded-md px-3 py-1.5 transition ${tab === id ? 'bg-wa text-black font-semibold' : 'text-zinc-400 hover:text-white'}`}
          >
            {label}
          </button>
        ))}
      </div>

      {tab === 'qr' ? (
        <div className="flex flex-col items-center gap-3">
          <div className="grid h-72 w-72 place-items-center rounded-xl bg-white p-2">
            {data.qr ? (
              <img src={data.qr} alt="WhatsApp QR" className="h-full w-full" />
            ) : (
              <span className="animate-pulse px-6 text-center text-sm text-zinc-500">Generating QR code…</span>
            )}
          </div>
          <p className="max-w-xs text-center text-sm text-zinc-400">
            WhatsApp → <b>Linked devices</b> → <b>Link a device</b> → scan this code.
          </p>
        </div>
      ) : (
        <form onSubmit={getCode} className="space-y-3">
          <label className="block text-sm text-zinc-400">Phone number (with country code, no +)</label>
          <input
            value={phone}
            onChange={(e) => setPhone(e.target.value)}
            placeholder="94771234567"
            inputMode="numeric"
            className="w-full rounded-lg border border-line bg-ink px-3 py-2 font-mono outline-none focus:border-wa"
          />
          <button
            disabled={busy}
            className="rounded-lg bg-wa px-4 py-2 font-semibold text-black transition hover:brightness-110 disabled:opacity-50"
          >
            {busy ? 'Requesting…' : 'Get pairing code'}
          </button>
          {err && <p className="text-sm text-red-400">{err}</p>}
          {code && (
            <div className="rounded-xl border border-wa/40 bg-wa/10 p-4 text-center">
              <div className="font-mono text-3xl font-bold tracking-[0.25em] text-wa">{code}</div>
              <p className="mt-2 text-xs text-zinc-400">
                WhatsApp → Linked devices → Link a device → <b>Link with phone number instead</b>
              </p>
            </div>
          )}
        </form>
      )}
    </Card>
  );
}

/* ───────────────────────── connected card ───────────────────────── */
function ConnectedCard({ data, onLogout }) {
  return (
    <Card title="Connected account">
      <div className="flex items-center gap-4">
        <div className="grid h-14 w-14 place-items-center rounded-full bg-wa/15 text-2xl">🤖</div>
        <div className="min-w-0">
          <div className="truncate text-lg font-semibold">{data.name || 'WhatsApp account'}</div>
          <div className="font-mono text-sm text-zinc-400">+{data.phone}</div>
        </div>
      </div>
      <button
        onClick={onLogout}
        className="mt-5 rounded-lg border border-red-500/40 px-4 py-2 text-sm text-red-400 transition hover:bg-red-500/10"
      >
        Log out &amp; unlink
      </button>
    </Card>
  );
}

/* ─────────────────────────────── app ─────────────────────────────── */
export default function App() {
  const [data, setData] = useState(null);
  const [locked, setLocked] = useState(false);
  const [authError, setAuthError] = useState('');

  const load = useCallback(async () => {
    try {
      const auth = await fetch('/api/auth-required').then((r) => r.json());
      if (auth.required && !getPassword()) {
        setLocked(true);
        return;
      }
      setData(await api('/status'));
      setLocked(false);
      setAuthError('');
    } catch (e) {
      if (e.status === 401) {
        clearPassword();
        setAuthError(getPassword() ? 'Wrong password' : '');
        setLocked(true);
      }
    }
  }, []);

  useEffect(() => {
    load();
    const id = setInterval(load, 2500);
    return () => clearInterval(id);
  }, [load]);

  if (locked) return <Login onDone={() => { setAuthError('Wrong password?'); load(); }} error={authError} />;
  if (!data) return <div className="grid min-h-screen place-items-center text-zinc-500">Loading…</div>;

  const st = STATUS[data.status] || STATUS.idle;
  const online = data.status === 'open';
  const p = data.prefix;

  const logout = async () => {
    if (confirm('Unlink this WhatsApp account from the bot?')) await api('/logout', { method: 'POST' });
  };

  return (
    <div className="mx-auto max-w-5xl px-4 py-8 sm:py-12">
      {/* header */}
      <header className="mb-8 flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-3xl font-bold tracking-tight sm:text-4xl">
            <span className="text-wa">🔊</span> {data.botName}
          </h1>
          <p className="mt-1 text-sm text-zinc-400">Turn any video into a WhatsApp sound sticker.</p>
        </div>
        <div className="flex items-center gap-2 rounded-full border border-line bg-panel px-4 py-2 text-sm">
          <span className={`h-2.5 w-2.5 rounded-full ${st.dot} ${online ? 'pulse-ring' : ''}`} />
          {st.label}
        </div>
      </header>

      <div className="grid gap-5 lg:grid-cols-5">
        <div className="space-y-5 lg:col-span-2">
          {online ? <ConnectedCard data={data} onLogout={logout} /> : <LinkCard data={data} />}

          <Card title="Stats">
            <div className="grid grid-cols-2 gap-3">
              <Stat label="Stickers made" value={data.stats.stickers} />
              <Stat label="Commands run" value={data.stats.commands} />
              <Stat label="Errors" value={data.stats.errors} />
              <Stat label="Uptime" value={fmtUptime(data.uptime)} />
            </div>
          </Card>
        </div>

        <div className="space-y-5 lg:col-span-3">
          <Card title="Commands">
            <ul className="space-y-3">
              <li className="rounded-xl border border-line bg-ink/60 p-4">
                <code className="rounded bg-wa/15 px-2 py-0.5 font-mono text-wa">{p}as</code>
                <p className="mt-2 text-sm text-zinc-300">
                  Reply to a <b>video</b> with <code className="font-mono text-wa">{p}as</code> — the bot sends it back as a
                  sound sticker (image + audio).
                </p>
                <p className="mt-1 text-xs text-zinc-500">
                  Options: <code className="font-mono">{p}as 5</code> (5 sec) · <code className="font-mono">{p}as contain</code>{' '}
                  (no crop)
                </p>
              </li>
              <li className="rounded-xl border border-line bg-ink/60 p-4">
                <code className="rounded bg-wa/15 px-2 py-0.5 font-mono text-wa">{p}alive</code>
                <p className="mt-2 text-sm text-zinc-300">Check that the bot is running — shows uptime and stats.</p>
              </li>
            </ul>
          </Card>

          <Card title="Activity log">
            <div className="max-h-72 space-y-1 overflow-y-auto font-mono text-xs">
              {data.logs.length === 0 && <div className="text-zinc-500">No activity yet.</div>}
              {data.logs.map((l, i) => (
                <div key={i} className="flex gap-3">
                  <span className="shrink-0 text-zinc-600">{new Date(l.t).toLocaleTimeString()}</span>
                  <span
                    className={
                      l.level === 'error' ? 'text-red-400' : l.level === 'warn' ? 'text-amber-300' : 'text-zinc-300'
                    }
                  >
                    {l.message}
                  </span>
                </div>
              ))}
            </div>
          </Card>
        </div>
      </div>
    </div>
  );
}
