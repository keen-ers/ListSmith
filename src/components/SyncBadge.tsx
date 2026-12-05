import { useEffect, useState } from 'react';
import { onSyncStatus, syncNow, type SyncStatus } from '../lib/sync';
import { googleSignIn } from '../lib/google';

const ago = (t?: number) => {
  if (!t) return '';
  const m = Math.round((Date.now() - t) / 60000);
  return m < 1 ? 'just now' : m < 60 ? `${m} min ago` : `${Math.round(m / 60)} h ago`;
};

export default function SyncBadge() {
  const [s, setS] = useState<SyncStatus>({ state: 'idle' });
  const [, tick] = useState(0);
  useEffect(() => onSyncStatus(setS), []);
  useEffect(() => { const t = setInterval(() => tick((n) => n + 1), 30_000); return () => clearInterval(t); }, []);
  const label =
    s.state === 'syncing' ? (s.progress ?? 'Syncing…')
    : s.state === 'error' ? 'Sync failed'
    : s.state === 'off' ? 'Sync off'
    : s.state === 'signin' ? 'Sign in to sync'
    : s.state === 'tap' ? 'Tap to sync'
    : s.at ? `Synced ${ago(s.at)}` : 'Not synced yet';
  return (
    <button className={`syncbadge ${s.state}`} onClick={() => (s.state === 'signin' ? googleSignIn() : s.state === 'tap' ? googleSignIn('quick') : syncNow()).catch(() => undefined)} title={s.message ?? 'Sync now'}>
      {s.state === 'syncing' ? <span className="spin" aria-hidden="true" /> : <span className="dot" aria-hidden="true" />}{label}
    </button>
  );
}
